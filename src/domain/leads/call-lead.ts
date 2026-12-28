// A lead ops take on a call (docs/decisions/0288-attribution-and-conversions.md): the caller's name and number, and
// the channel the call came from, which ops must pick, since a call carries nothing else, until a tracking number per
// channel says it instead. A new number is a person and a phone lead, answered on the call and never chased, as a
// WhatsApp lead is (docs/decisions/0396-whoever-writes-is-a-lead.md); a number one of our people has is a touch of
// theirs, their first touch left as it was; one whose name came with no proof of the number takes the pincode and, until
// they have a visit on the books, the name. Someone marked not a client who then calls is a phone lead too. Both are
// audited. A lead's call is logged with their contacts, the city they said is kept, and one lost is lost no more
// (docs/decisions/0413-leads-for-growth.md), each task it clears leaving as a call logged by whoever took it
// (docs/decisions/0434-task-exits.md); a client's leaves nothing else on their record.

import type { DeclaredChannel } from "../../policy/channels.ts";
import { isLead } from "../clients/leads.ts";
import { isHeldSql, notAClientSql } from "../clients/not-a-client.ts";
import {
  knownSince,
  knownSinceCall,
  madeByCallSql,
  nameTyped,
  personByMobile,
  pincodeTold,
} from "../clients/people.ts";
import { saidCityStatements } from "../clients/said-city.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { recordLeadConversionStatement } from "../attribution/conversions.ts";
import { withAttribution } from "../attribution/attribution.ts";
import { lostWhoCalled } from "../attribution/lost-again.ts";
import {
  NOTHING_CARRIED,
  NO_CODES,
  numberClaimStatements,
  resolveCodes,
  touchStatement,
} from "../attribution/touches.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";
import { contactStatements } from "./lead-contacts.ts";

export interface CallLead {
  readonly name: string;
  readonly mobileE164: string;
  readonly channel: DeclaredChannel;
  /** Where they are, as they said; a known number keeps the pincode it has. */
  readonly pincode?: string | undefined;
  /** The city a lead said, one that may be set (src/domain/clients/said-city.ts); what is known stands without one. */
  readonly city?: string | undefined;
  readonly testRecord: boolean;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
  /** Does the write that logs a lead's call, recording each task of theirs it clears (src/http/task-board.ts). */
  readonly clearing: <T>(personId: string, work: () => Promise<T>) => Promise<T>;
}

/**
 * The call's touch, the channel ops picked on it, with the chats the number sent before we knew it, and the lead it
 * made pointed at it where it made one.
 */
async function callTouch(db: D1Database, call: CallLead, personId: string, leadId: string | null): Promise<void> {
  const { statement, recorded } = touchStatement(db, {
    at: call.now,
    via: "call",
    visitorId: null,
    personId,
    mobileE164: null,
    carried: NOTHING_CARRIED,
    resolved: await resolveCodes(db, NO_CODES),
    declared: { channel: call.channel, by: "ops" },
    adConsent: null,
    userAgent: null,
    clientIp: null,
  });
  const lead =
    leadId === null ? [] : [db.prepare("UPDATE leads SET touch_id = ?2 WHERE id = ?1").bind(leadId, recorded.id)];
  await withAttribution(db, personId, [statement, ...numberClaimStatements(db, personId), ...lead], call.now);
}

/** The lead a call made, and its event. */
const leadStatements = (
  db: D1Database,
  call: Pick<CallLead, "now" | "requestId">,
  lead: { readonly id: string; readonly personId: string },
): D1PreparedStatement[] => {
  const at = call.now.toISOString();
  return [
    db
      .prepare("INSERT INTO leads (id, person_id, created_at, source, request_id) VALUES (?1, ?2, ?3, 'phone', ?4)")
      .bind(lead.id, lead.personId, at, call.requestId),
    db
      .prepare(
        "INSERT INTO events (id, created_at, name, subject_id, payload_json) VALUES (?1, ?2, 'lead_created', ?3, ?4)",
      )
      .bind(crypto.randomUUID(), at, lead.id, JSON.stringify({ source: "phone", city: null })),
    recordLeadConversionStatement(db, {
      eventId: crypto.randomUUID(),
      leadId: lead.id,
      personId: lead.personId,
      sourceUrl: null,
      now: call.now,
    }),
  ];
};

/**
 * What the call says of someone we know: the pincode of one whose name came with no proof of the number, and the name
 * until they have a visit on the books; and a lead, for one marked not a client.
 */
async function knownCaller(
  db: D1Database,
  call: CallLead,
  known: { readonly id: string; readonly not_a_client: number },
): Promise<string | null> {
  const leadId = known.not_a_client === 1 ? crypto.randomUUID() : null;
  await db.batch([
    pincodeTold(db, known.id, call.pincode),
    nameTyped(db, { mobile: call.mobileE164, name: call.name, proved: true }),
    ...(leadId === null ? [] : leadStatements(db, call, { id: leadId, personId: known.id })),
  ]);
  return leadId;
}

/** What a call from a lead leaves on their record: the contact, the city they said, and that they are lost no more. */
async function callLogged(db: D1Database, call: CallLead, personId: string): Promise<void> {
  if (!(await isLead(db, personId))) return;
  const { actor, requestId, now, city } = call;
  const by = { personId, actor, requestId, now };
  await call.clearing(personId, () =>
    db.batch([
      ...(city === undefined ? [] : saidCityStatements(db, { ...by, city })),
      ...contactStatements(db, { ...by, way: "call", outcome: "spoke", note: null, followUpAt: "as_set" }),
      lostWhoCalled(db, personId, now.toISOString()),
    ]),
  );
}

/** The assistant that took the call. */
export const ASSISTANT: AuditActor = { kind: "system", id: "calls" };

/** The lead a call to us made of person ?1, as it ended or while it went on, dated after ?2. */
const BY_A_LATER_CALL = `SELECT l.id FROM leads l WHERE l.person_id = ?1 AND l.created_at > ?2
  AND ${madeByCallSql("l")}`;

/**
 * What the lead of person `personId` is owed by a call of theirs that ended `at` and is read only now: `theirs` where a
 * later call made it, which this one came before; `new` where they were on no record of ours as they called, and have come
 * to be on one since by some other way. Null for whoever we knew by then, or who is marked not a client since.
 */
export async function leadOwedByCall(
  db: D1Database,
  { personId, at }: { readonly personId: string; readonly at: Date },
): Promise<"theirs" | "new" | null> {
  const found = await db
    .prepare(
      `SELECT EXISTS (${BY_A_LATER_CALL}) AS theirs FROM people p
       WHERE p.id = ?1 AND p.created_at > ?2 AND ${isHeldSql("p")}`,
    )
    .bind(personId, at.toISOString())
    .first<{ theirs: number }>();
  if (found === null) return null;
  return found.theirs === 1 ? "theirs" : "new";
}

/** Dates the lead a later call made by this one, which came first, for a batch of the caller's. */
export function leadSinceCall(
  db: D1Database,
  { personId, at }: { readonly personId: string; readonly at: Date },
): D1PreparedStatement[] {
  const [of, ended] = [personId, at.toISOString()];
  return [
    db
      .prepare(
        `UPDATE touches SET at = ?2 WHERE id IN (SELECT made.touch_id FROM leads made WHERE made.id IN (${BY_A_LATER_CALL}))`,
      )
      .bind(of, ended),
    db
      .prepare(`UPDATE events SET created_at = ?2 WHERE name = 'lead_created' AND subject_id IN (${BY_A_LATER_CALL})`)
      .bind(of, ended),
    db
      .prepare(
        `UPDATE conversions SET occurred_at = ?2 WHERE event = 'lead_submit' AND subject_id IN (${BY_A_LATER_CALL})`,
      )
      .bind(of, ended),
    db.prepare(`UPDATE leads SET created_at = ?2 WHERE id IN (${BY_A_LATER_CALL})`).bind(of, ended),
    knownSince(db, personId, at),
  ];
}

/**
 * Somebody new who called us, and their lead (docs/decisions/0471-what-a-call-to-us-comes-to.md), for a batch of the
 * caller's, from when their call ended. Refused where the number became somebody's meanwhile. Where they are on record since
 * by another way, it is their lead too, and how they first reached us; refused where another call of theirs made one
 * meanwhile.
 */
export function leadByCalling(
  db: D1Database,
  caller: Pick<CallLead, "mobileE164" | "testRecord" | "requestId" | "now"> & {
    /** The call's own ID, which the lead has too, so that no call makes two. */
    readonly id: string;
    readonly personId: string;
    readonly name: string | null;
    /** When their call ended. */
    readonly at: Date;
    readonly isOnRecord: boolean;
  },
): { readonly id: string; readonly statements: D1PreparedStatement[] } {
  const { id, personId, mobileE164: mobile, name, testRecord, requestId, now, isOnRecord } = caller;
  const at = caller.at.toISOString();
  const { statement, recorded } = touchStatement(db, {
    ...{ at: caller.at, via: "call", visitorId: null, personId, mobileE164: null, carried: NOTHING_CARRIED },
    ...{ resolved: { inviteCode: null, codeKind: null, linkId: null, linkTags: null }, declared: null },
    ...{ adConsent: null, userAgent: null, clientIp: null },
  });
  const made = {
    id: personId,
    mobile,
    name: name ?? "",
    nameProved: false,
    testRecord,
    contactable: "as_before",
    at,
  } as const;
  const entry = {
    ...({ surface: "ops", actor: ASSISTANT, action: "lead.call", requestId } as const),
    ...{ subject: { kind: "person", id: personId } as const, detail: { channel: recorded.channel, known: false } },
  };
  const isFirst = db
    .prepare(
      `UPDATE person_attribution SET first_touch_id = ?2 WHERE person_id = ?1
         AND (SELECT t.at FROM touches t WHERE t.id = first_touch_id) > ?3`,
    )
    .bind(personId, recorded.id, at);
  const statements = [
    isOnRecord ? knownSinceCall(db, personId, caller.at) : personByMobile(db, made),
    ...leadStatements(db, { requestId, now: caller.at }, { id, personId }),
    statement,
    ...numberClaimStatements(db, personId),
    db.prepare("UPDATE leads SET touch_id = ?2 WHERE id = ?1").bind(id, recorded.id),
    ...(isOnRecord ? [isFirst] : []),
    auditStatement(db, entry, now),
  ];
  return { id, statements };
}

/** Takes the call: the person it is, and the lead it made, which the CRM is to hear of; none for one we know. */
export async function leadFromCall(
  db: D1Database,
  call: CallLead,
): Promise<{ readonly personId: string; readonly leadId: string | null }> {
  const at = call.now.toISOString();
  const audited = (personId: string, known: boolean) =>
    auditStatement(
      db,
      {
        surface: "ops",
        actor: call.actor,
        action: "lead.call",
        subject: { kind: "person", id: personId },
        requestId: call.requestId,
        detail: { channel: call.channel, known },
      },
      call.now,
    );
  const known = await db
    .prepare(`SELECT p.id, ${notAClientSql("p")} AS not_a_client FROM people p WHERE p.id = ${personOfNumberSql("?1")}`)
    .bind(call.mobileE164)
    .first<{ id: string; not_a_client: number }>();
  if (known !== null) {
    const leadId = await knownCaller(db, call, known);
    await callTouch(db, call, known.id, leadId);
    await audited(known.id, true).run();
    await callLogged(db, call, known.id);
    return { personId: known.id, leadId };
  }
  const personId = crypto.randomUUID();
  const leadId = crypto.randomUUID();
  await db.batch([
    personByMobile(db, {
      id: personId,
      mobile: call.mobileE164,
      name: call.name,
      nameProved: true,
      testRecord: call.testRecord,
      contactable: "as_before",
      at,
      pincode: call.pincode,
    }),
    ...leadStatements(db, call, { id: leadId, personId }),
    audited(personId, false),
  ]);
  await callTouch(db, call, personId, leadId);
  await callLogged(db, call, personId);
  return { personId, leadId };
}
