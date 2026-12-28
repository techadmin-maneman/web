// Every consent is written here, and nowhere else. The ledger only ever gains rows, so each write names the rule
// that decides whether it adds one.

import type { NoticePurpose } from "../../config/notices.ts";
import type { ConsentSource } from "../../policy/consents.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { personOfNumberSql, standingRecordSql } from "../../lib/second-numbers.ts";

/**
 * Whether a write adds a row:
 * - "always": an agreement given just now, on the page that asked for it;
 * - "each_time": each answer said on a call, dated when it was said, of someone on record and not erased
 *   (docs/decisions/0475-a-demo-booked-on-a-call.md): once for the one moment, and no yes where a STOP has come since;
 * - "if_changed": unless the person's latest row for the purpose gives the same answer under the same notice;
 * - "if_undecided": only while the person has no row for the purpose, so a decision they made stands;
 * - "if_unanswered": the same, of someone on record and not erased;
 * - "if_granted": only while the person's latest row for the purpose is a yes, so a withdrawal is recorded once;
 * - "if_asked_not": only while the person has asked us not to contact them (../../lib/asked-not.ts);
 * - "if_asked_not_of_it": the same, but not where they asked on a call, which left the yes they had given to the purpose.
 */
export type ConsentRule =
  | "always"
  | "each_time"
  | "if_changed"
  | "if_undecided"
  | "if_unanswered"
  | "if_granted"
  | "if_asked_not"
  | "if_asked_not_of_it";

/** The notice a withdrawal is recorded under, as an erasure's is. */
export const WITHDRAWAL_NOTICE = "withdrawal";

/** Whose consent it is: by ID, by whose record stands for that one as it is written, or by number where the same batch writes the person. */
type ConsentPerson = { readonly id: string } | { readonly standing: string } | { readonly mobileE164: string };

export interface ConsentAnswer {
  readonly person: ConsentPerson;
  readonly purpose: NoticePurpose;
  readonly granted: boolean;
  /** The version of the notice the person was shown. */
  readonly notice: string;
  /** Where it was given; null where the app did not say which screen. */
  readonly source: ConsentSource | null;
  readonly rule: ConsentRule;
  readonly ipHash: string | null;
  /** When it was given, as an ISO timestamp; or as the call to us keeps it (calls_to_us.no_messages_at), and never where it keeps none. */
  readonly givenAt: string | { readonly onCall: string };
  /** Typed with a number nobody had proved. */
  readonly isTyped?: boolean;
}

/** A consent's write, to run in a batch. It returns the row's created_at only when it adds the row `id`. */
interface ConsentWrite {
  readonly id: string;
  readonly statement: D1PreparedStatement;
}

const PERSON_BY_ID = "?2";
const PERSON_BY_MOBILE = personOfNumberSql("?2");

function personSql(person: ConsentPerson): string {
  if ("standing" in person) return standingRecordSql(PERSON_BY_ID);
  return "id" in person ? PERSON_BY_ID : PERSON_BY_MOBILE;
}

function personValue(person: ConsentPerson): string {
  if ("standing" in person) return person.standing;
  return "id" in person ? person.id : person.mobileE164;
}

/** The rule as a condition on the person's earlier rows for the purpose. */
function ruleCondition(rule: ConsentRule, person: string, givenAt: string): string {
  if (rule === "always") return "";
  if (rule === "each_time") {
    return `WHERE EXISTS (SELECT 1 FROM people WHERE id = ${person} AND erased_at IS NULL) AND ${givenAt} IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM consents
        WHERE person_id = ${person} AND purpose = ?3 AND granted = ?5 AND created_at = ${givenAt})
      AND (?5 = 0 OR NOT EXISTS (SELECT 1 FROM call_stops
        WHERE person_id = ${person} AND source <> 'on_call' AND at >= ${givenAt}))`;
  }
  if (rule === "if_asked_not") return `WHERE ${askedNotSql(person)}`;
  if (rule === "if_asked_not_of_it") {
    return `WHERE ${askedNotSql(person)} AND NOT (?3 = 'whatsapp_visits' AND EXISTS (SELECT 1 FROM call_stops
      WHERE person_id = ${person} AND source = 'on_call') AND COALESCE(
      (SELECT granted FROM consents WHERE person_id = ${person} AND purpose = ?3 AND created_at < ?6
       ORDER BY created_at DESC, rowid DESC LIMIT 1), 0) = 1)`;
  }
  if (rule === "if_undecided" || rule === "if_unanswered") {
    const living = `AND EXISTS (SELECT 1 FROM people WHERE id = ${person} AND erased_at IS NULL)`;
    return `WHERE NOT EXISTS (SELECT 1 FROM consents WHERE person_id = ${person} AND purpose = ?3)
            ${rule === "if_unanswered" ? living : ""}`;
  }
  if (rule === "if_granted") {
    return `WHERE (SELECT granted FROM consents WHERE person_id = ${person} AND purpose = ?3
                   ORDER BY created_at DESC, rowid DESC LIMIT 1) = 1`;
  }
  return `WHERE NOT EXISTS (
         SELECT 1 FROM (SELECT granted, notice_version FROM consents WHERE person_id = ${person} AND purpose = ?3
                        ORDER BY created_at DESC, rowid DESC LIMIT 1)
         WHERE granted = ?5 AND notice_version = ?4
       )`;
}

/**
 * Records a consent under its rule. The write itself applies the rule, rather than a read before it, so two taps
 * at once cannot both add a row.
 */
export function recordConsent(db: D1Database, answer: ConsentAnswer): ConsentWrite {
  const id = crypto.randomUUID();
  const person = personSql(answer.person);
  const givenAt = typeof answer.givenAt === "string" ? "?6" : "(SELECT no_messages_at FROM calls_to_us WHERE id = ?6)";
  const statement = db
    .prepare(
      `INSERT INTO consents (id, person_id, purpose, notice_version, granted, created_at, ip_hash, source, typed)
       SELECT ?1, ${person}, ?3, ?4, ?5, ${givenAt}, ?7, ?8, ?9
       ${ruleCondition(answer.rule, person, givenAt)}
       RETURNING created_at`,
    )
    .bind(
      id,
      personValue(answer.person),
      answer.purpose,
      answer.notice,
      answer.granted ? 1 : 0,
      typeof answer.givenAt === "string" ? answer.givenAt : answer.givenAt.onCall,
      answer.ipHash,
      answer.source,
      answer.isTyped === true ? 1 : 0,
    );
  return { id, statement };
}

/** The person's latest yes to a purpose since `since`, whatever was said after it: under which notice, and where. */
export const latestYes = (
  db: D1Database,
  asked: { readonly personId: string; readonly purpose: NoticePurpose; readonly since: string },
): Promise<{
  readonly notice: string;
  readonly source: ConsentSource | null;
} | null> =>
  db
    .prepare(
      `SELECT notice_version AS notice, source FROM consents
       WHERE person_id = ?1 AND purpose = ?2 AND granted = 1 AND created_at > ?3
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .bind(asked.personId, asked.purpose, asked.since)
    .first();

/**
 * The person's latest word on a purpose as a subquery: 1, 0, or NULL where they never gave one. `personColumn`
 * names the person's ID in the query it sits in. Consents are append-only, so the latest one stands.
 */
export const latestConsentSql = (personColumn: string, purpose: NoticePurpose): string =>
  `(SELECT c.granted FROM consents c WHERE c.person_id = ${personColumn} AND c.purpose = '${purpose}'
    ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1)`;

/** Whether the person's latest word on this purpose is yes. */
export async function consentGiven(db: D1Database, personId: string, purpose: NoticePurpose): Promise<boolean> {
  const latest = await db
    .prepare(
      `SELECT granted FROM consents WHERE person_id = ?1 AND purpose = ?2
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
    .bind(personId, purpose)
    .first<{ granted: number }>();
  return latest?.granted === 1;
}
