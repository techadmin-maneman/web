// Two records of one client merged by a Care manager (docs/decisions/0397-merging-two-clients.md): what each holds, and
// what the client will be whichever is kept, read before; then the merge, all of it in one batch.

import { failedToMerge } from "../../lib/d1-errors.ts";
import { hasNumber } from "../../lib/has-number.ts";
import { hasName } from "../../lib/person-name.ts";
import { refreshAttribution, withAttribution } from "../attribution/attribution.ts";
import { paidToDateSql } from "../clients/client-list.ts";
import { auditStatement, opsEntry, type Written } from "../platform/audit.ts";
import { maintenanceUnderWay } from "../platform/maintenance.ts";
import { joinedProfile } from "./joined-profile.ts";
import { attributionStatements, endedNotesLetGo } from "./merge-attribution.ts";
import { addressAfter, addressHeld, oneAddressRefusal, type AddressHeld } from "../clients/merged-address.ts";
import { outsideStatements } from "../clients/merged-outside.ts";
import type { Pair } from "../clients/merged-people.ts";
import type { SavedAddress } from "../clients/profile.ts";
import { mergeStatements } from "./merge-records.ts";

/** What a merge puts together, as one record has it or as the client will. */
interface Figures {
  /** Empty for someone who gave none. */
  readonly name: string;
  /** The number they sign in with; a gone one (../../lib/mobile.ts) for a record that gave its number up. */
  readonly mobile: string;
  readonly secondNumbers: readonly string[];
  /** Those to come and those done. */
  readonly visits: number;
  /** In paise, less what was refunded. */
  readonly paid: number;
}

export interface RecordToMerge extends Figures {
  readonly id: string;
  /** When they first booked; null for someone who has not. */
  readonly clientSince: string | null;
  /** When they became a lead; null for a client, and for someone who is neither. */
  readonly leadSince: string | null;
  /** The messages between us: theirs, our replies and the automatic ones. */
  readonly messages: number;
}

interface Row {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
  readonly client_since: string | null;
  readonly lead_since: string | null;
  readonly second_numbers: string;
  readonly visits: number;
  readonly paid: number;
  readonly messages: number;
}

const RECORD = `SELECT record.id, record.name, record.mobile_e164, record.client_since,
    iif(record.client_since IS NULL, (SELECT MIN(l.created_at) FROM leads l WHERE l.person_id = record.id), NULL) AS lead_since,
    (SELECT json_group_array(json_object('mobile', s.mobile_e164, 'added_at', s.added_at)) FROM second_numbers s
       WHERE s.person_id = record.id) AS second_numbers,
    (SELECT COUNT(*) FROM appointments a WHERE a.person_id = record.id AND a.deleted_at IS NULL
       AND a.window_start IS NOT NULL AND a.window_end IS NOT NULL AND a.status <> 'cancelled') AS visits,
    ${paidToDateSql("record.id")} AS paid,
    (SELECT COUNT(*) FROM chat_messages m JOIN conversations c ON c.id = m.conversation_id
       WHERE c.person_id = record.id AND m.direction <> 'note')
      + (SELECT COALESCE(SUM(c.archived_messages), 0) FROM conversations c WHERE c.person_id = record.id)
      + (SELECT COUNT(*) FROM outbound_messages o WHERE o.person_id = record.id AND o.state = 'sent') AS messages
  FROM people record WHERE record.id IN (?1, ?2) AND record.erased_at IS NULL`;

interface SecondNumber {
  readonly mobile: string;
  readonly added_at: string;
}

const secondsOf = (row: Row) => JSON.parse(row.second_numbers) as readonly SecondNumber[];

const recordOf = (row: Row): RecordToMerge => ({
  id: row.id,
  name: row.name,
  mobile: row.mobile_e164,
  secondNumbers: secondsOf(row).map((second) => second.mobile),
  clientSince: row.client_since,
  leadSince: row.lead_since,
  visits: row.visits,
  paid: row.paid,
  messages: row.messages,
});

/** The client as they will be, and where their visits will go. */
interface After extends Figures {
  /** Null where neither record has one. */
  readonly address: SavedAddress | null;
}

type Held = RecordToMerge & AddressHeld & { readonly seconds: readonly SecondNumber[] };

/**
 * The number they will sign in with: the kept record's, the other's where it has none, else the second one that either
 * had last, as signInWithSecond (../clients/people.ts) writes it.
 */
function signsInWith(kept: Held, merged: Held): string {
  const [last] = [...kept.seconds, ...merged.seconds].sort(
    (a, b) => b.added_at.localeCompare(a.added_at) || a.mobile.localeCompare(b.mobile),
  );
  return [kept.mobile, merged.mobile].find(hasNumber) ?? last?.mobile ?? kept.mobile;
}

/** What the client will be with `kept` kept and `merged` merged into it, as ./merge-records.ts writes them. */
function afterMerging(kept: Held, merged: Held): After {
  const mobile = signsInWith(kept, merged);
  return {
    name: hasName(kept.name) ? kept.name : merged.name,
    mobile,
    secondNumbers: [...kept.secondNumbers, ...merged.secondNumbers, merged.mobile].filter(
      (number) => hasNumber(number) && number !== mobile,
    ),
    visits: kept.visits + merged.visits,
    paid: kept.paid + merged.paid,
    address: addressAfter(kept, merged),
  };
}

/** The two records, each with the client as they will be where it is the one kept; null where either no longer stands. */
export async function recordsToMerge(
  db: D1Database,
  ids: readonly [string, string],
  now: Date,
): Promise<(RecordToMerge & { readonly after: After })[] | null> {
  const { results } = await db
    .prepare(RECORD)
    .bind(...ids)
    .all<Row>();
  const held = (id: string) => results.find((row) => row.id === id);
  const rows = [held(ids[0]), held(ids[1])] as const;
  if (rows[0] === undefined || rows[1] === undefined || rows[0].id === rows[1].id) return null;
  const [first, second] = [recordOf(rows[0]), recordOf(rows[1])];
  const [firstAt, secondAt] = await Promise.all([addressHeld(db, first.id, now), addressHeld(db, second.id, now)]);
  const [ours, theirs] = [
    { ...first, ...firstAt, seconds: secondsOf(rows[0]) },
    { ...second, ...secondAt, seconds: secondsOf(rows[1]) },
  ];
  return [
    { ...first, after: afterMerging(ours, theirs) },
    { ...second, after: afterMerging(theirs, ours) },
  ];
}

/** Whether `merged` was merged into `kept` already, as by a first press whose answer was lost. */
export const isMerged = async (db: D1Database, { kept, merged }: Pair): Promise<boolean> =>
  (await db.prepare("SELECT 1 FROM people WHERE id = ?1 AND merged_into = ?2").bind(merged, kept).first()) !== null;

/**
 * Merges the one into the other, audited: "gone" where either no longer stands, erased or merged meanwhile, and why
 * where one address cannot do for the visits to come; "unavailable" while the database is being restored, when nothing
 * would refuse a record no longer standing (migration 0279). Pressed again once done, it only works out again how they
 * found us, which follows the batch.
 */
export async function mergeClients(
  db: D1Database,
  merging: Pair & Written,
): Promise<"merged" | "gone" | "visit_booked" | "address_required" | "unavailable"> {
  const { kept, merged, now } = merging;
  if (kept === merged) return "gone";
  if (await isMerged(db, merging)) {
    await refreshAttribution(db, kept, now);
    return "merged";
  }
  if ((await maintenanceUnderWay(db)) !== null) return "unavailable";
  const refusal = await oneAddressRefusal(db, merging, now);
  if (refusal !== null) return refusal;
  // Nothing merges until staff say they spoke to the client, so every entry says it.
  const entry = opsEntry(merging, "client.merge", { kind: "person", id: kept }, { merged, spoke_to_client: true });
  const statements = [
    endedNotesLetGo(db, merging),
    ...mergeStatements(db, merging, now),
    ...(await joinedProfile(db, merging)),
    ...attributionStatements(db, merging, now.toISOString()),
    ...(await outsideStatements(db, merging, now)),
    auditStatement(db, entry, now),
  ];
  try {
    await withAttribution(db, kept, statements, now);
    return "merged";
  } catch (error) {
    if (!failedToMerge(error)) throw error;
    return (await isMerged(db, merging)) ? "merged" : "gone";
  }
}
