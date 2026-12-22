// Whoever has a number next gets a chat of their own from our first message to them, a login code's line included
// (src/domain/care/automatic-messages.ts, src/domain/care/chat-opened.ts): never the chat its last holder left there,
// whose words stay theirs. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { keepLoginCode } from "../../../src/domain/care/automatic-messages.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { createLogger } from "../../../src/log.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { aPerson } from "../fixtures/index.ts";
import { captureLogs, fakeDependencies, LOCAL_CONFIG, markDatabase, NOW } from "../helpers.ts";
import { askToChange, confirmChange, FIRST, KEPT, merge, rows, SECOND, twoRecords } from "../merging/merged.ts";
import { insertJob } from "../tryon-fixtures.ts";

const PASSED_ON = "+919810000021";
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const writes = (text: string, minutes: number, mobileE164 = PASSED_ON) =>
  fileInbound(env.DB, { mobileE164, text, providerMessageId: null, at: later(minutes) });

const movesTo = async (id: string, personId: string, to: string, minutes: number) => {
  await askToChange(id, personId, to, later(minutes));
  await confirmChange(id, later(minutes));
};

/** Our message to the person, sent as the queue's consumer sends it. */
async function weWrite(personId: string, minutes: number) {
  const id = `m-${personId}-${String(minutes)}`;
  await insertJob({ id: `job-${id}`, state: "ready", result_key: "results/job.png" });
  await env.DB.prepare(
    `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at)
     VALUES (?1, ?2, ?3, 'tryon_result', ?4, 'queued', ?2)`,
  )
    .bind(id, later(minutes).toISOString(), personId, `job-${id}`)
    .run();
  const messaging: MessagingProvider = {
    send: () => Promise.resolve({ ok: true, providerMessageId: `wa-${id}` }),
    connection: () => Promise.resolve({ open: true }),
  };
  const deps = fakeDependencies({ now: () => later(minutes), messaging });
  await sendMessage({ db: env.DB, config: LOCAL_CONFIG, deps, log: createLogger(), messageId: id });
}

const codeSent = (minutes: number, mobileE164 = PASSED_ON) =>
  keepLoginCode(env.DB, { mobileE164, providerMessageId: `code-${String(minutes)}`, at: later(minutes) });

/** Whose each chat is, the number it is on (null once off it), and what was said in it. */
const chats = async () =>
  (
    await rows(
      `SELECT c.person_id, iif(c.mobile_e164 LIKE '+%', c.mobile_e164, NULL) AS mobile,
         (SELECT group_concat(m.text, ' / ') FROM chat_messages m WHERE m.conversation_id = c.id) AS said
       FROM conversations c ORDER BY c.opened_at, c.person_id`,
    )
  ).map((row) => ({ ...row }));

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  await aPerson({ id: "p-first", name: "Dev Rana", mobile_e164: PASSED_ON });
});

describe("a number passed on", () => {
  beforeEach(async () => {
    await writes("Is Saturday free?", 0);
    await movesTo("nc-1", "p-first", "+919810000022", 10);
    await aPerson({ id: "p-next", name: "Om Pillai", mobile_e164: PASSED_ON });
  });

  const LEFT = { person_id: "p-first", mobile: null, said: "Is Saturday free?" };

  it("gives its new holder a chat of their own with our first message to them", async () => {
    await weWrite("p-next", 20);
    expect(await chats()).toEqual([LEFT, { person_id: "p-next", mobile: PASSED_ON, said: null }]);
  });

  it("files a login code's line in that chat, not the last holder's", async () => {
    await codeSent(20);
    expect(await chats()).toEqual([LEFT, { person_id: "p-next", mobile: PASSED_ON, said: "Login code sent" }]);
  });

  it("goes on in the new holder's chat once they write", async () => {
    await codeSent(20);
    await writes("Hello", 30);
    expect(await chats()).toEqual([LEFT, { person_id: "p-next", mobile: PASSED_ON, said: "Login code sent / Hello" }]);
  });

  it("gives each holder their own when it is passed on twice", async () => {
    await codeSent(20);
    await writes("Hello", 30);
    await movesTo("nc-2", "p-next", "+919810000023", 40);
    await aPerson({ id: "p-last", name: "Yash Gill", mobile_e164: PASSED_ON });
    await codeSent(50);
    expect(await chats()).toEqual([
      LEFT,
      { person_id: "p-next", mobile: null, said: "Login code sent / Hello" },
      { person_id: "p-last", mobile: PASSED_ON, said: "Login code sent" },
    ]);
  });
});

it("leaves a merged client's chat on the number that is theirs too", async () => {
  await twoRecords();
  await writes("Is Saturday free?", 0, SECOND);
  await merge();
  await codeSent(20, SECOND);
  await weWrite(KEPT, 30);
  expect(await chats()).toEqual([
    { person_id: KEPT, mobile: SECOND, said: "Is Saturday free? / Login code sent" },
    { person_id: KEPT, mobile: FIRST, said: null },
  ]);
});
