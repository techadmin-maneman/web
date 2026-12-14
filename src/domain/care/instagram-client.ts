// An Instagram chat's person (docs/decisions/0414-instagram-in-the-inbox.md): whoever writes there has given no number, so
// Care link the account to a client we have, or save it as someone new under the number they give. Someone new is a
// lead from Instagram, dated when they first wrote; a number we know is the client who has it, and nobody is made
// twice. Linked to the wrong one, it is taken off them again. Audited.

import type { EnvironmentName } from "../../config/environments.ts";
import { failedNotNullOn } from "../../lib/d1-errors.ts";
import { instagramAccountOf } from "../../lib/instagram-account.ts";
import { personOfNumber } from "../../lib/second-numbers.ts";
import type { HeardFrom } from "../../policy/heard-from.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import { setHeardFrom } from "../attribution/attribution.ts";
import { writeWithChatTouch } from "../attribution/chat-touch.ts";
import { lostWhoWroteInChat } from "../attribution/lost-again.ts";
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

/** The chat made the person's, with whoever answers them, a lead lost open again, and the entry. */
const linked = (
  db: D1Database,
  change: Change,
  chat: AccountChat,
  { personId, saved }: { readonly personId: string; readonly saved: boolean },
): D1PreparedStatement[] => [
  // Fails the batch whole where the chat became somebody's since it was read, or they were erased: when it was opened
  // cannot be nothing.
  db
    .prepare(
      `UPDATE conversations SET opened_at = NULL WHERE id = ?1 AND (person_id IS NOT NULL
         OR NOT EXISTS (SELECT 1 FROM people WHERE id = ?2 AND erased_at IS NULL))`,
    )
    .bind(change.conversationId, personId),
  db
    .prepare("UPDATE conversations SET person_id = ?2, updated_at = ?3 WHERE id = ?1 AND person_id IS NULL")
    .bind(change.conversationId, personId, change.now.toISOString()),
  carePersonStatement(db, personId, change.now),
  lostWhoWroteInChat(db, chat.mobile_e164, change.now.toISOString()),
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

/**
 * Runs `write`, and once more where what it read had changed by the time it wrote: the chat became somebody's, or the
 * number did. Read again, each is as it now stands.
 */
async function asItStands<Done>(write: () => Promise<Done>): Promise<Done> {
  try {
    return await write();
  } catch (error) {
    if (!failedNotNullOn(error, "conversations.opened_at") && !failedNotNullOn(error, "leads.person_id")) throw error;
    return write();
  }
}

const stands = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db.prepare("SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL").bind(personId).first()) !== null;

/** Links the account to the client `personId`, whom the caller has been let reach. */
export const linkAccount = (db: D1Database, change: Change, personId: string): Promise<Linked> =>
  asItStands(async () => {
    const chat = await accountChat(db, change.conversationId);
    if (typeof chat === "string") return chat;
    if (!(await stands(db, personId))) return "not_found";
    await db.batch(linked(db, change, chat, { personId, saved: false }));
    return "done";
  });

/**
 * Takes the account off the client `personId`, whom it was linked to by mistake: the chat is nobody's again, what was said
 * in it with it, to be linked or saved as any other. Their record stays, with whatever else came of the link, a matter
 * sent to their city among it, which names the chat no more: one kept for it would never be let go. "moved" where the chat
 * is not theirs by now.
 */
export async function unlinkAccount(
  db: D1Database,
  change: Change,
  personId: string,
): Promise<"done" | "not_found" | "moved"> {
  const { conversationId, actor, requestId, now } = change;
  const chat = await accountChat(db, conversationId);
  if (chat === "not_found") return chat;
  try {
    await db.batch([
      // Fails the batch whole where the chat is not theirs: when it was opened cannot be nothing.
      db
        .prepare("UPDATE conversations SET opened_at = NULL WHERE id = ?1 AND person_id IS NOT ?2")
        .bind(conversationId, personId),
      db
        .prepare("UPDATE conversations SET person_id = NULL, updated_at = ?3 WHERE id = ?1 AND person_id = ?2")
        .bind(conversationId, personId, now.toISOString()),
      db.prepare("UPDATE city_matters SET conversation_id = NULL WHERE conversation_id = ?1").bind(conversationId),
      auditStatement(
        db,
        {
          ...{ surface: "ops", actor, action: "chat.unlink", requestId },
          ...{ subject: { kind: "conversation", id: conversationId }, detail: { person: personId } },
        },
        now,
      ),
    ]);
  } catch (error) {
    if (!failedNotNullOn(error, "conversations.opened_at")) throw error;
    return "moved";
  }
  return "done";
}

type Saving = Change & { readonly environment: EnvironmentName };
interface Saved {
  readonly done: Linked;
  /** The lead made, which the CRM is to hear of; null where nobody new was. */
  readonly leadId: string | null;
  /** The number was a client's already, whose the chat is now. */
  readonly numberKnown: boolean;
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
 */
export const saveAccount = (db: D1Database, change: Saving, client: NewClient): Promise<Saved> =>
  asItStands(() => saved(db, change, client));

async function saved(db: D1Database, change: Saving, client: NewClient): Promise<Saved> {
  const chat = await accountChat(db, change.conversationId);
  if (typeof chat === "string") return { done: chat, leadId: null, numberKnown: false };
  const known = await personOfNumber(db, client.mobileE164);
  if (known !== null) {
    await db.batch(linked(db, change, chat, { personId: known, saved: false }));
    return { done: "done", leadId: null, numberKnown: true };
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
        // Typed for them, under a number they only told us: one given with it proved takes its place.
        nameProved: false,
        testRecord: testRecordAtCreation(change.environment, client.name),
        contactable: "as_before",
        at: wroteAt.toISOString(),
      }),
      ...chatLeadStatements(db, lead),
      ...linked(db, change, chat, { personId, saved: true }),
    ],
    { leadId: lead.id, personId, mobileE164: chat.mobile_e164, wroteAt, via: "instagram" },
    change.now,
  );
  if (client.heardFrom !== null)
    await setHeardFrom(db, { ...change, personId, heardFrom: client.heardFrom, other: null });
  return { done: "done", leadId: lead.id, numberKnown: false };
}
