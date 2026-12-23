// What the tests of the messages ops write themselves (src/domain/messages/own-messages.ts) share: a promotional one in
// both languages, adding it, and its words as WhatsApp's answers leave them. All made up.

import { env } from "cloudflare:workers";
import { addOwnMessage, type NewMessage } from "../../../src/domain/messages/own-messages.ts";
import type { OwnMessageId } from "../../../src/policy/own-messages.ts";
import { NOW } from "../basics.ts";

export const BOOK = "https://maneman.in/book";
export const ASHA = { actor: { kind: "staff", id: "asha@team.test" } as const, requestId: "req-1", now: NOW };
export const STOP = { en: "Stop these messages", hi: "ये मैसेज बंद करें" };

export const promotional = (changes: Partial<NewMessage> = {}): NewMessage => ({
  name: "Pick another day",
  kind: "promotional",
  aboutVisit: false,
  words: {
    en: { text: "Hi {{1}}, sorry this day went.\nPick another: {{3}}", labels: ["Pick a day", STOP.en] },
    hi: { text: "नमस्ते {{1}}, यह दिन नहीं रहा।\nदूसरा दिन चुनें: {{3}}", labels: ["दिन चुनें", STOP.hi] },
  },
  ...changes,
});

/** One about a visit, which says its day. */
export const aboutTheirVisit = (): NewMessage => ({
  name: "The day before",
  kind: "visit",
  aboutVisit: true,
  words: {
    en: { text: "Hi {{1}}, we see you on {{2}} then.", labels: [] },
    hi: { text: "नमस्ते {{1}}, हम {{2}} को मिलते हैं।", labels: [] },
  },
});

export async function added(message: NewMessage = promotional()): Promise<OwnMessageId> {
  const answer = await addOwnMessage(env.DB, message, BOOK, ASHA);
  if (answer.outcome !== "added") throw new Error(`${answer.language}: ${answer.why}`);
  return answer.id;
}

/** The database, with one write of someone else's between what is read of it and what is then written. */
export const beatenBy = (write: () => Promise<unknown>): D1Database =>
  new Proxy(env.DB, {
    get(db, key) {
      if (key !== "batch") return Reflect.get(db, key, db) as unknown;
      return async (statements: D1PreparedStatement[]) => {
        await write();
        return db.batch(statements);
      };
    },
  });

/** Both languages of a message's words, in every version, as one of WhatsApp's answers. */
export const standAll = (id: string, status: string) =>
  env.DB.prepare(
    "UPDATE message_wording_texts SET status = ?2 WHERE wording_id IN (SELECT id FROM message_wordings WHERE message = ?1)",
  )
    .bind(id, status)
    .run();
export const passAll = (id: string) => standAll(id, "passed");
