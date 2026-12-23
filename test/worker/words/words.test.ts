// The Words page's API (src/routes/ops/words.ts, src/domain/words/words.ts; docs/decisions/0126-the-words-page.md):
// every line of the site and the after-hours reply, a line given new words once they pass the checks, its history, and
// a line put back to the code's wording.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { TEMPLATES } from "../../../src/config/message-templates.ts";
import type { App } from "../../../src/http/context.ts";
import { appFor, fakeDependencies, markDatabase, request } from "../helpers.ts";

let ops: App;

interface Word {
  key: string;
  surface: string;
  text: string;
  now: string;
  changed: { by: string; at: string } | null;
}

const REPLY = "message:care_after_hours_v1";
const REWORDED = "Thank you for writing.\nWe're back at {{1}} and will answer by {{2}}.";

const set = (key: string, text: string | null) =>
  request(ops, "/api/words", {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify({ key, text }),
  });

const words = async () => (await (await request(ops, "/api/words")).json<{ words: Word[] }>()).words;

beforeEach(async () => {
  await markDatabase();
  ops = appFor("local", fakeDependencies(), {}, "ops");
});

describe("the Words page", () => {
  it("lists the site's copy and the after-hours reply, each at the code's wording until changed", async () => {
    const listed = await words();
    expect(listed.length).toBeGreaterThan(600);
    expect(listed.filter((word) => word.surface === "message")).toEqual([
      expect.objectContaining({
        key: REPLY,
        text: TEMPLATES.care_after_hours_v1,
        now: TEMPLATES.care_after_hours_v1,
        changed: null,
      }),
    ]);
  });

  it("gives a line new words that keep its details, and keeps every wording it has had", async () => {
    const answer = await set(REPLY, REWORDED);
    expect(answer.status).toBe(200);
    const { word } = await answer.json<{ word: Word }>();
    expect(word.now).toBe(REWORDED);
    expect(word.changed).not.toBeNull();
    expect((await words()).find((word) => word.key === REPLY)?.now).toBe(REWORDED);

    const back = await set(REPLY, null);
    expect(await back.json()).toMatchObject({ word: { now: TEMPLATES.care_after_hours_v1, changed: null } });
    const history = await request(ops, `/api/words/history?key=${encodeURIComponent(REPLY)}`);
    expect((await history.json<{ versions: { text: string | null }[] }>()).versions.map((each) => each.text)).toEqual([
      null,
      REWORDED,
    ]);
    const { results } = await env.DB.prepare(
      "SELECT action, subject_id FROM audit_log WHERE action = 'word.set'",
    ).all();
    expect(results).toEqual([
      { action: "word.set", subject_id: REPLY },
      { action: "word.set", subject_id: REPLY },
    ]);
  });

  it("records nothing when a line is saved with the wording already in force", async () => {
    const first = await (await set(REPLY, REWORDED)).json<{ word: Word }>();
    const again = await set(REPLY, REWORDED);
    expect(again.status).toBe(200);
    expect((await again.json<{ word: Word }>()).word.changed).toEqual(first.word.changed);
    const code = await set(REPLY, TEMPLATES.care_after_hours_v1);
    expect(code.status).toBe(200);
    await set(REPLY, null);
    await set(REPLY, null);
    const history = await request(ops, `/api/words/history?key=${encodeURIComponent(REPLY)}`);
    expect((await history.json<{ versions: { text: string | null }[] }>()).versions.map((each) => each.text)).toEqual([
      null,
      REWORDED,
    ]);
  });

  it("refuses words that drop a detail, name the visit on the lock screen, or type a price", async () => {
    const dropped = await set(REPLY, "Thank you for writing.\nWe're back at {{1}}.");
    expect(await dropped.json()).toMatchObject({ error: { code: "invalid_request", fields: ["text.holes"] } });
    const named = await set(REPLY, "About your hair patch visit.\nWe're back at {{1}} and will reply by {{2}}.");
    expect(await named.json()).toMatchObject({ error: { fields: ["text.first_line"] } });
    const site = (await words()).find((word) => word.surface === "site" && !/[{]/.test(word.text));
    const priced = await set(site?.key ?? "", "From Rs. 30,000, fitted at home.");
    expect(await priced.json()).toMatchObject({ error: { fields: ["text.price"] } });
  });

  it("knows no line it does not list", async () => {
    expect((await set("site:legal/privacy.body", "Anything")).status).toBe(404);
    expect((await request(ops, "/api/words/history?key=message%3Alogin_code_v1")).status).toBe(404);
  });

  it("knows no message a flow sends, whose words change in its flow", async () => {
    const reworded = "Hi {{1}}, see you tomorrow.\n{{2}}: {{3}}, {{4}}, with {{5}}. To move it, open the Mane Man app.";
    expect((await set("message:visit_reminder_v1", reworded)).status).toBe(404);
  });
});
