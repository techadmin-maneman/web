// The after-hours answer (src/domain/care/after-hours.ts, src/routes/hooks/evolution.ts;
// docs/decisions/0133-the-after-hours-reply.md): a message sent while Care are off is answered once that night from our
// number with when they are back, and the chat still waits on us. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { indiaInstant } from "../../../src/lib/india-time.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { appFor, captureLogs, fakeDependencies, fakeQueue, LOCAL_SETTINGS, markDatabase, request } from "../helpers.ts";
import { insertPerson } from "../tryon-fixtures.ts";

const TOKEN = "a-webhook-token-of-at-least-thirty-two-chars";
const EVOLUTION: NonNullable<Settings["messaging"]["evolution"]> = {
  baseUrl: "https://bridge.example",
  apiKey: "evolution-instance-key",
  instance: "maneman",
  webhookToken: TOKEN,
};
const ANSWER = "Thank you for your message.\nWe're back at 9:30 am tomorrow and will reply by 10 am.";

let sent: { to: string; text: string }[];

const messaging = (): MessagingProvider => ({
  send: () => Promise.resolve({ ok: true, providerMessageId: "wa-1" }),
  connection: () => Promise.resolve({ open: true }),
  reply: (to, text) => {
    sent.push({ to, text });
    return Promise.resolve({ ok: true, providerMessageId: `wa-r${String(sent.length)}` });
  },
});

/** A message to our number at an India time, as the bridge posts it; `settings` changes messaging's own. */
const written = (text: string, date: string, time: string, settings: Partial<Settings["messaging"]> = {}) =>
  request(
    appFor("local", fakeDependencies({ messaging: messaging(), now: () => indiaInstant(date, time) }), {
      messaging: { ...LOCAL_SETTINGS.messaging, evolution: EVOLUTION, ...settings },
    }),
    "/api/hooks/evolution",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        event: "messages.upsert",
        instance: "maneman",
        data: {
          key: { remoteJid: "919810000001@s.whatsapp.net", fromMe: false, id: crypto.randomUUID() },
          message: { conversation: text },
          messageType: "conversation",
        },
      }),
    },
    { MESSAGE_QUEUE: fakeQueue() },
  );

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  sent = [];
  await insertPerson("p1", "+919810000001", "Arjun Mehta");
});

describe("the after-hours answer", () => {
  it("answers a message sent after Care close, once that night, and keeps it in the chat as automatic", async () => {
    await written("Is tomorrow still on?", "2026-10-12", "22:10");
    await written("Also, can I move it?", "2026-10-12", "23:40");
    await written("Hello?", "2026-10-13", "07:30");
    expect(sent).toEqual([{ to: "+919810000001", text: ANSWER }]);
    const { results } = await env.DB.prepare(
      "SELECT direction, author, text, delivery FROM chat_messages WHERE direction = 'out'",
    ).all();
    expect(results).toEqual([{ direction: "out", author: "auto", text: ANSWER, delivery: "sent" }]);
  });

  it("goes in the words the Words page last set, and in the code's once they are taken back", async () => {
    const setTo = (text: string | null, at: string) =>
      env.DB.prepare(
        `INSERT INTO word_versions (id, key, text, set_by, set_at)
         VALUES (?1, 'message:care_after_hours_v1', ?2, 'growth@maneman.test', ?3)`,
      )
        .bind(crypto.randomUUID(), text, at)
        .run();
    await setTo("Thank you for writing.\nCare are back at {{1}}, and answer by {{2}}.", "2026-10-10T06:30:00.000Z");
    await written("Is tomorrow still on?", "2026-10-12", "22:10");
    await setTo(null, "2026-10-13T06:30:00.000Z");
    await written("And the day after?", "2026-10-13", "22:10");
    expect(sent.map(({ text }) => text)).toEqual([
      "Thank you for writing.\nCare are back at 9:30 am tomorrow, and answer by 10 am.",
      ANSWER,
    ]);
  });

  it("stands beneath the message it answers, though both carry the same instant", async () => {
    await written("Is tomorrow still on?", "2026-10-12", "22:10");
    const chat = await env.DB.prepare("SELECT id FROM conversations").first<{ id: string }>();
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const { items } = await (
      await request(ops, `/api/conversations/${chat?.id ?? ""}`)
    ).json<{ items: { kind: string; at: string }[] }>();
    expect(items.map((item) => item.kind)).toEqual(["in", "auto"]);
    expect(items[0]?.at).toBe(items[1]?.at);
  });

  it("leaves the chat waiting on us, with the client's last message its last line", async () => {
    await written("Is tomorrow still on?", "2026-10-12", "22:10");
    const row = await env.DB.prepare("SELECT state FROM conversations").first();
    expect(row).toEqual({ state: "open" });
  });

  it("answers again the next night, and never in hours", async () => {
    await written("Is tomorrow still on?", "2026-10-12", "22:10");
    await written("Thanks!", "2026-10-13", "12:00");
    await written("One more thing", "2026-10-13", "21:30");
    expect(sent).toHaveLength(2);
  });

  // The answer said only the hour, so a message at 10 pm was told Care were back "at 9 am", the next day.
  it("says Care are back tomorrow, or, to a message after midnight, at the hour that morning", async () => {
    await written("Up late", "2026-10-13", "01:30");
    expect(sent).toEqual([
      { to: "+919810000001", text: "Thank you for your message.\nWe're back at 9:30 am and will reply by 10 am." },
    ]);
  });

  it("sends nothing while messaging is off", async () => {
    await written("Is tomorrow still on?", "2026-10-12", "22:10", { enabled: false });
    expect(sent).toEqual([]);
  });

  it("is held back, as every automatic message is, from a number off staging's allowlist", async () => {
    await written("Is tomorrow still on?", "2026-10-12", "22:10", { allowlist: ["+919810000099"] });
    expect(sent).toEqual([]);
    await written("Still there?", "2026-10-12", "22:40", { allowlist: ["+919810000001"] });
    expect(sent).toEqual([{ to: "+919810000001", text: ANSWER }]);
  });

  it("leaves a STOP to its own answer", async () => {
    await written("STOP", "2026-10-12", "22:10");
    expect(sent).toEqual([]);
  });
});
