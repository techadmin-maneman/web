// Whoever writes to our number is a lead (docs/decisions/0396-whoever-writes-is-a-lead.md): at their first message, a
// person by its number, under the name they gave themselves on WhatsApp, with a WhatsApp lead, the touch that brought
// them and a Care person. A STOP alone makes none, nor does a technician; one they sent before is their no to our
// messages. Care say who is no client to be (./mark-not-a-client.ts).

import type { EnvironmentName } from "../../config/environments.ts";
import type { Logger } from "../../log.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import { isStopReply } from "../../policy/consents.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import { nameFromWhatsapp } from "../../policy/whatsapp-name.ts";
import { recordLeadConversionStatement } from "../attribution/conversions.ts";
import { writeWithChatTouch } from "../attribution/chat-touch.ts";
import { nameTyped, personByMobile } from "../clients/people.ts";
import { carePersonStatement } from "./care-people.ts";

/** Someone who wrote to us and is in no record of ours, when they first did, and when they sent a STOP, if they did. */
interface Writer {
  readonly mobileE164: string;
  readonly wroteAt: Date;
  readonly stoppedAt: Date | null;
}

/** How many people one run of the cron makes: each is a batch of a dozen statements. */
const MADE_PER_RUN = 40;
/** How many chats one run reads for them: one with a STOP alone in it stays nobody's. */
const READ_PER_RUN = 200;

/** The chats nobody is known by: no client's, no lead's and no technician's. */
const OF_NOBODY = `SELECT n.id FROM conversations n WHERE n.person_id IS NULL AND ${hasNumberSql("n.mobile_e164")}
  AND NOT EXISTS (SELECT 1 FROM technicians t WHERE t.mobile_e164 = n.mobile_e164)`;
const WHAT_THEY_WROTE = `SELECT c.mobile_e164 AS mobile, COALESCE(m.text, '') AS text, m.sent_at AS at
  FROM conversations c JOIN chat_messages m ON m.conversation_id = c.id AND m.direction = 'in'`;
const IN_ORDER = "ORDER BY c.last_message_at DESC, m.sent_at, m.rowid";

/** Those who wrote more than a STOP, of the latest chats nobody is known by or of one number's. */
async function writers(db: D1Database, mobileE164?: string): Promise<Writer[]> {
  const read =
    mobileE164 === undefined
      ? db
          .prepare(
            `${WHAT_THEY_WROTE} WHERE c.id IN (${OF_NOBODY} ORDER BY n.last_message_at DESC LIMIT ?1) ${IN_ORDER}`,
          )
          .bind(READ_PER_RUN)
      : db
          .prepare(`${WHAT_THEY_WROTE} WHERE c.id IN (${OF_NOBODY} AND n.mobile_e164 = ?1) ${IN_ORDER}`)
          .bind(mobileE164);
  const { results } = await read.all<{ mobile: string; text: string; at: string }>();
  const chats = Map.groupBy(results, ({ mobile }) => mobile);
  return [...chats].flatMap(([mobile, messages]) => {
    const wrote = messages.find(({ text }) => !isStopReply(text));
    if (wrote === undefined) return [];
    const stop = messages.find(({ text }) => isStopReply(text));
    return [
      { mobileE164: mobile, wroteAt: new Date(wrote.at), stoppedAt: stop === undefined ? null : new Date(stop.at) },
    ];
  });
}

interface Making {
  readonly environment: EnvironmentName;
  readonly requestId: string;
  readonly now: Date;
  /** What keeps a STOP they sent before as their no (../messages/stop-messages.ts). */
  readonly stopBeforeKnown: (
    db: D1Database,
    stop: { readonly personId: string; readonly requestId: string; readonly sentAt: Date },
  ) => D1PreparedStatement[];
}

/**
 * The lead and its event, for a caller's batch: dated when they first wrote. Where `whose` is given, SQL over a person,
 * it is for someone it holds of, and the batch fails for anyone else.
 */
export const chatLeadStatements = (
  db: D1Database,
  lead: {
    readonly id: string;
    readonly personId: string;
    readonly wroteAt: Date;
    readonly requestId: string;
    /** Where they wrote; WhatsApp unless said. */
    readonly source?: "whatsapp" | "instagram";
  },
  whose: (alias: string) => string = () => "TRUE",
): D1PreparedStatement[] => [
  db
    .prepare(
      `INSERT INTO leads (id, person_id, created_at, source, request_id)
       VALUES (?1, (SELECT p.id FROM people p WHERE p.id = ?2 AND ${whose("p")}), ?3, ?5, ?4)`,
    )
    .bind(lead.id, lead.personId, lead.wroteAt.toISOString(), lead.requestId, lead.source ?? "whatsapp"),
  db
    .prepare(
      "INSERT INTO events (id, created_at, name, subject_id, payload_json) VALUES (?1, ?2, 'lead_created', ?3, ?4)",
    )
    .bind(
      crypto.randomUUID(),
      lead.wroteAt.toISOString(),
      lead.id,
      JSON.stringify({ source: lead.source ?? "whatsapp", city: null }),
    ),
  recordLeadConversionStatement(db, {
    eventId: crypto.randomUUID(),
    leadId: lead.id,
    personId: lead.personId,
    sourceUrl: null,
    now: lead.wroteAt,
  }),
];

/** Makes a writer a person with their lead, in one batch, which gives them their chat too (migration 0163's trigger). */
async function makeLead(db: D1Database, writer: Writer, name: string, making: Making): Promise<void> {
  const { mobileE164, wroteAt, stoppedAt } = writer;
  const lead = { id: crypto.randomUUID(), personId: crypto.randomUUID(), wroteAt, requestId: making.requestId };
  const statements = [
    personByMobile(db, {
      id: lead.personId,
      mobile: mobileE164,
      name,
      nameProved: false,
      testRecord: testRecordAtCreation(making.environment, name),
      contactable: "as_before",
      at: wroteAt.toISOString(),
    }),
    ...chatLeadStatements(db, lead),
    ...(stoppedAt === null ? [] : making.stopBeforeKnown(db, { ...lead, sentAt: stoppedAt })),
    carePersonStatement(db, lead.personId, making.now),
  ];
  await writeWithChatTouch(
    db,
    statements,
    { leadId: lead.id, personId: lead.personId, mobileE164, wroteAt },
    making.now,
  );
}

/**
 * Makes whoever just wrote a lead, at their first message; a lead we have with no name takes the one they now give on
 * WhatsApp.
 */
export async function leadFromMessage(
  db: D1Database,
  message: Making & { readonly mobileE164: string; readonly name: string | null },
): Promise<void> {
  const name = nameFromWhatsapp(message.name);
  const [writer] = await writers(db, message.mobileE164);
  if (writer !== undefined) return makeLead(db, writer, name, message);
  if (name !== "") await nameTyped(db, { mobile: message.mobileE164, name, proved: false }).run();
}

/**
 * Makes leads of those who wrote and are none yet: before this rule, or whose first message's lead failed. Their name
 * comes with their next message. One that fails, as where their own message makes them a lead meanwhile, waits for the
 * next run and holds up nobody; every one failing is the job's failure, which ops are told of. How many it made.
 */
export async function leadsFromChats(db: D1Database, making: Making & { readonly log: Logger }): Promise<number> {
  let made = 0;
  const failures: unknown[] = [];
  for (const writer of (await writers(db)).slice(0, MADE_PER_RUN)) {
    try {
      await makeLead(db, writer, "", making);
      made += 1;
    } catch (error) {
      making.log.warn("chat_lead_not_made", { error });
      failures.push(error);
    }
  }
  if (made === 0 && failures.length > 0) throw failures[0];
  return made;
}
