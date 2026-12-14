// An Instagram chat's person (docs/decisions/0414-instagram-in-the-inbox.md): whoever writes there has given no number, so
// Care link the account to a client we have, or save it as someone new under the number they give. Someone new is a
// lead from Instagram, dated when they first wrote; a number we know is the client who has it, and nobody is made
// twice. Audited.

import type { EnvironmentName } from "../../config/environments.ts";
import { instagramAccountOf } from "../../lib/instagram-account.ts";
import { personOfNumber } from "../../lib/second-numbers.ts";
import type { HeardFrom } from "../../policy/heard-from.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import { setHeardFrom } from "../attribution/attribution.ts";
import { writeWithChatTouch } from "../attribution/chat-touch.ts";
import { personByMobile } from "../clients/people.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { carePersonStatement } from "./care-people.ts";
import { chatLeadStatements } from "./leads-from-chats.ts";

interface Change {
  readonly conversationId: string;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

interface AccountChat {
  readonly person_id: string | null;
  readonly mobile_e164: string;
  readonly wrote_at: string;
}

/** The chat, where it is an Instagram account's that is nobody's yet; "linked" where it is somebody's. */
async function accountChat(db: D1Database, conversationId: string): Promise<AccountChat | "not_found" | "linked"> {
  const chat = await db
    .prepare(
      `SELECT c.person_id, c.mobile_e164, COALESCE((SELECT MIN(m.sent_at) FROM chat_messages m
         WHERE m.conversation_id = c.id AND m.direction = 'in'), c.opened_at) AS wrote_at
       FROM conversations c WHERE c.id = ?1`,
    )
    .bind(conversationId)
    .first<AccountChat>();
  if (chat === null || instagramAccountOf(chat.mobile_e164) === null) return "not_found";
  return chat.person_id === null ? chat : "linked";
}

/** The chat made the person's, with whoever answers them, and the entry. */
const linked = (db: D1Database, change: Change, personId: string, saved: boolean): D1PreparedStatement[] => [
  db
    .prepare("UPDATE conversations SET person_id = ?2, updated_at = ?3 WHERE id = ?1 AND person_id IS NULL")
    .bind(change.conversationId, personId, change.now.toISOString()),
  carePersonStatement(db, personId, change.now),
  auditStatement(
    db,
    {
      surface: "ops",
      actor: change.actor,
      action: saved ? "chat.save" : "chat.link",
      subject: { kind: "conversation", id: change.conversationId },
      requestId: change.requestId,
      detail: { person: personId },
    },
    change.now,
  ),
];

type Linked = "done" | "not_found" | "linked";

/** Links the account to the client `personId`, whom the caller has been let reach. */
export async function linkAccount(db: D1Database, change: Change, personId: string): Promise<Linked> {
  const chat = await accountChat(db, change.conversationId);
  if (typeof chat === "string") return chat;
  await db.batch(linked(db, change, personId, false));
  return "done";
}

/** Someone new, as Care save them from the chat. */
export interface NewClient {
  readonly name: string;
  readonly mobileE164: string;
  /** How they heard of us; null where they did not say. */
  readonly heardFrom: HeardFrom | null;
}

/**
 * Saves the account as someone new under the number they gave, with their lead, or links it to whoever has that number.
 * The lead made, which the CRM is to hear of; null where nobody new was.
 */
export async function saveAccount(
  db: D1Database,
  change: Change & { readonly environment: EnvironmentName },
  client: NewClient,
): Promise<{ readonly done: Linked; readonly leadId: string | null }> {
  const chat = await accountChat(db, change.conversationId);
  if (typeof chat === "string") return { done: chat, leadId: null };
  const known = await personOfNumber(db, client.mobileE164);
  if (known !== null) {
    await db.batch(linked(db, change, known, false));
    return { done: "done", leadId: null };
  }
  const wroteAt = new Date(chat.wrote_at);
  const personId = crypto.randomUUID();
  const lead = {
    id: crypto.randomUUID(),
    personId,
    wroteAt,
    requestId: change.requestId,
    source: "instagram",
  } as const;
  await writeWithChatTouch(
    db,
    [
      personByMobile(db, {
        id: personId,
        mobile: client.mobileE164,
        name: client.name,
        nameProved: true,
        testRecord: testRecordAtCreation(change.environment, client.name),
        contactable: "as_before",
        at: wroteAt.toISOString(),
      }),
      ...chatLeadStatements(db, lead),
      ...linked(db, change, personId, true),
    ],
    { leadId: lead.id, personId, mobileE164: chat.mobile_e164, wroteAt, via: "instagram" },
    change.now,
  );
  if (client.heardFrom !== null)
    await setHeardFrom(db, { ...change, personId, heardFrom: client.heardFrom, other: null });
  return { done: "done", leadId: lead.id };
}
