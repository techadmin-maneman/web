// Stopping our WhatsApp messages without signing in, as easily as agreeing to them: the signed link a reminder or
// the launch alert ends with withdraws the consent it was sent under, and a STOP reply withdraws both WhatsApp
// consents and is answered once. A withdrawal is written only while the purpose is given, with its audit entry in
// the same batch; a STOP also records a no, in that batch, to each purpose its sender had not answered, as does a lead
// who tells staff not to contact them again.

import type { Composed } from "./visit-message-text.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { firstNameOf } from "../../lib/names.ts";
import { hasName } from "../../lib/person-name.ts";
import { signToken, verifyToken, type SigningSecret } from "../../lib/signed-token.ts";
import { isMessagePurpose, MESSAGE_PURPOSES, type ConsentSource, type MessagePurpose } from "../../policy/consents.ts";
import { stopCalls } from "./call-stops.ts";
import { auditStatementIfWritten, type AuditActor } from "../platform/audit.ts";
import { type ConsentAnswer, recordConsent, WITHDRAWAL_NOTICE, type ConsentRule } from "../privacy/consents.ts";
import { hearsOfTheirOwnSql } from "../privacy/own-visit-messages.ts";
import { queueMessage } from "./queued-messages.ts";
import { personOfNumber, standingRecord } from "../../lib/second-numbers.ts";

/** How long a stop link works: a reminder may be read, and acted on, long after it came. */
const STOP_LINK_LIFETIME_MS = 365 * DAY_MS;

/** Whose consent a stop link withdraws, and which. */
interface StopLinkSubject {
  readonly personId: string;
  readonly purpose: MessagePurpose;
}

/** The link to the site's /stop page. The token goes in the fragment, which no server receives or logs. */
export async function stopLink(
  origin: string,
  signingKey: SigningSecret,
  subject: StopLinkSubject,
  now: Date,
): Promise<string> {
  const expires = new Date(now.getTime() + STOP_LINK_LIFETIME_MS);
  const token = await signToken(signingKey, "stop_messages", `${subject.purpose} ${subject.personId}`, expires);
  return `${origin}/stop#${token}`;
}

/**
 * The subject of a stop link's token, or null when it is forged, expired or names no purpose we message under. One sent
 * to a record merged since is the client's it was merged into.
 */
export async function readStopToken(
  db: D1Database,
  signingKey: SigningSecret,
  token: string,
  now: Date,
): Promise<StopLinkSubject | null> {
  const subject = await verifyToken(signingKey, "stop_messages", token, now);
  if (subject === null) return null;
  const [purpose, personId] = subject.split(" ");
  if (personId === undefined || !isMessagePurpose(purpose)) return null;
  return { personId: (await standingRecord(db, personId)) ?? personId, purpose };
}

interface Withdrawal {
  readonly personId: string;
  readonly purposes: readonly MessagePurpose[];
  readonly source: Extract<ConsentSource, "message_link" | "whatsapp_stop" | "told_staff" | "on_call">;
  /** The member of staff they told; left out where they withdrew it themselves. */
  readonly staff?: AuditActor;
  readonly ipHash: string | null;
  readonly requestId: string | null;
  readonly now: Date;
  /** When they said it, where that is not now. */
  readonly givenAt?: ConsentAnswer["givenAt"];
}

/**
 * One purpose's no and its audit entry, each written under the rule given: a withdrawal only while the person still
 * gives it; a STOP's no to a purpose only while they have said nothing on it; one said on a call each time, to whichever
 * record stands for them by then.
 */
export function withdrawalStatements(
  db: D1Database,
  withdrawal: Withdrawal,
  purpose: MessagePurpose,
  rule: Extract<ConsentRule, "each_time" | "if_granted" | "if_undecided" | "if_unanswered"> = "if_granted",
) {
  const consent = recordConsent(db, {
    person: rule === "each_time" ? { standing: withdrawal.personId } : { id: withdrawal.personId },
    purpose,
    granted: false,
    notice: WITHDRAWAL_NOTICE,
    source: withdrawal.source,
    rule,
    ipHash: withdrawal.ipHash,
    givenAt: withdrawal.givenAt ?? withdrawal.now.toISOString(),
  });
  const audit = auditStatementIfWritten(
    db,
    {
      surface: withdrawal.staff === undefined ? "public" : "ops",
      actor: withdrawal.staff ?? { kind: "client", id: withdrawal.personId },
      ...(withdrawal.staff === undefined ? {} : { subject: { kind: "person", id: withdrawal.personId } }),
      action: "consent.switch",
      requestId: withdrawal.requestId,
      detail: { purpose, granted: false, source: withdrawal.source },
    },
    withdrawal.now,
    { table: "consents", id: consent.id },
  );
  return { consent, audit };
}

type Write = ReturnType<typeof withdrawalStatements>;

const statementsOf = (writes: readonly Write[]) => writes.flatMap(({ consent, audit }) => [consent.statement, audit]);

/** The IDs of the consent rows a batch wrote, of the writes it began with: each write is its row, then its audit. */
function writtenOf(writes: readonly Write[], results: readonly D1Result[]): string[] {
  return writes
    .filter((_write, index) => (results[index * 2]?.results.length ?? 0) > 0)
    .map(({ consent }) => consent.id);
}

/**
 * Withdraws each purpose the person still gives, or records their no to one they never answered, as a launch's message may
 * rest on another yes of theirs (../booking/city-waitlist.ts). Returns the IDs of the rows written: none if they had
 * said no to all of them.
 */
export async function withdraw(db: D1Database, withdrawal: Withdrawal): Promise<string[]> {
  const writes = withdrawal.purposes.map((purpose) => withdrawalStatements(db, withdrawal, purpose));
  const written = writtenOf(writes, await db.batch(statementsOf(writes)));
  if (written.length > 0) return written;
  // Merged since their record was read: what they gave is the kept record's by now.
  const standing = await standingRecord(db, withdrawal.personId);
  if (standing !== null && standing !== withdrawal.personId) return withdraw(db, { ...withdrawal, personId: standing });
  const unanswered = withdrawal.purposes.map((purpose) =>
    withdrawalStatements(db, withdrawal, purpose, "if_unanswered"),
  );
  return writtenOf(unanswered, await db.batch(statementsOf(unanswered)));
}

const stopOf = (said: { readonly personId: string; readonly requestId: string; readonly now: Date }): Withdrawal => ({
  ...said,
  purposes: MESSAGE_PURPOSES,
  source: "whatsapp_stop",
  ipHash: null,
});

/** A no to each purpose its sender has not answered. */
const noToUnanswered = (db: D1Database, stop: Withdrawal): Write[] =>
  stop.purposes.map((purpose) => withdrawalStatements(db, stop, purpose, "if_undecided"));

/**
 * A STOP sent before we knew the number, for the batch that makes its sender a person: their no, from when they sent it
 * (docs/decisions/0396-whoever-writes-is-a-lead.md).
 */
export const stopBeforeKnown = (
  db: D1Database,
  stop: { readonly personId: string; readonly requestId: string; readonly sentAt: Date },
): D1PreparedStatement[] => [
  ...statementsOf(noToUnanswered(db, stopOf({ personId: stop.personId, requestId: stop.requestId, now: stop.sentAt }))),
  stopCalls(db, { personId: stop.personId, source: "whatsapp_stop", now: stop.sentAt }),
];

/**
 * Someone told staff, or said on a call, not to contact them again: their no to our calls and to our WhatsApp messages,
 * for a batch of the caller's. One said on a call leaves their yes to messages about their visits, for a visit booked;
 * the rest sent under it is stopped as it goes (../../lib/asked-not.ts). `now` is when they said so.
 */
export function toldToStop(
  db: D1Database,
  told: Pick<Withdrawal, "personId" | "requestId" | "now"> &
    ({ readonly source: "told_staff"; readonly staff: AuditActor } | { readonly source: "on_call" }),
): D1PreparedStatement[] {
  const purposes = told.source === "on_call" ? (["whatsapp_launches"] as const) : MESSAGE_PURPOSES;
  const no: Withdrawal = { ...told, purposes, ipHash: null };
  const given = no.purposes.map((purpose) => withdrawalStatements(db, no, purpose));
  return [...statementsOf([...given, ...noToUnanswered(db, no)]), stopCalls(db, told)];
}

/** Whether we message somebody without a yes of theirs: about their own visits, or by their place on a waitlist. */
const messagedUnasked = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 WHERE ${hearsOfTheirOwnSql("?1")} OR EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.person_id = ?1)`,
    )
    .bind(personId)
    .first()) !== null;

/**
 * A STOP reply from a number: withdraws what its person still gives, and records their no to each of our WhatsApp messages
 * they had said nothing on, so no one calls them on it either (docs/posthog/PLAN.md, 3.4). The one answer saying so is
 * queued where it took back a yes, or where the first no is of somebody we messaged without one. The flows' calls stop
 * with them. `alsoStops` gives what else does: staff's calls, for a lead (../leads/stopped.ts). Returns the answer's ID, or
 * null for a number that is no one's, an erased person, or nothing left to withdraw.
 */
export async function stopByReply(
  db: D1Database,
  input: { mobileE164: string; requestId: string; now: Date },
  alsoStops: (personId: string) => Promise<readonly D1PreparedStatement[]>,
): Promise<string | null> {
  const personId = await personOfNumber(db, input.mobileE164);
  if (personId === null) return null;

  const stop = stopOf({ personId, requestId: input.requestId, now: input.now });
  // Read before the batch, whose own no ends it.
  const isMessaged = await messagedUnasked(db, personId);
  // One batch, as the inbox files a message once: each no to a purpose not answered reads the withdrawals before it,
  // so a purpose just withdrawn is not written twice.
  const withdrawals = stop.purposes.map((purpose) => withdrawalStatements(db, stop, purpose));
  const firstNoes = noToUnanswered(db, stop);
  const results = await db.batch([
    ...statementsOf(withdrawals),
    ...statementsOf(firstNoes),
    stopCalls(db, { personId, source: "whatsapp_stop", now: input.now }),
    ...(await alsoStops(personId)),
  ]);
  const [answered] = writtenOf(isMessaged ? [...withdrawals, ...firstNoes] : withdrawals, results);
  if (answered === undefined) return null;

  const messageId = crypto.randomUUID();
  const at = input.now.toISOString();
  await queueMessage(db, {
    id: messageId,
    personId,
    kind: "messages_stopped",
    subject: { kind: "consent", id: answered },
    at,
  }).run();
  return messageId;
}

/** The answer to a STOP reply. It needs no consent: it answers the person's own message. */
export async function composeMessagesStopped(db: D1Database, personId: string): Promise<Composed> {
  const person = await db.prepare("SELECT name FROM people WHERE id = ?1").bind(personId).first<{ name: string }>();
  if (person === null) return { skip: "no such person" };
  return {
    template: "messages_stopped_v1",
    params: [hasName(person.name) ? firstNameOf(person.name) : "there"],
    hindi: {},
  };
}
