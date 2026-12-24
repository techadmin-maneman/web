// "Send a test" (src/routes/ops/step-tests.ts) with MSG91 faked: it goes to a number on a staff record alone, in the
// words going out, and leaves nothing in a chat or a count; and the mobile on a staff record, never a client's.
// All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { copyMessage } from "../../../src/domain/messages/own-messages.ts";
import { wordedSamplesOf } from "../../../src/domain/messages/template-samples.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import { createMsg91Messaging, SEND_URL } from "../../../src/providers/messaging/msg91.ts";
import { fakeFetch, json, NOW } from "../basics.ts";
import { aPerson } from "../fixtures/index.ts";
import { appFor, fakeDependencies, LOCAL_SETTINGS, markDatabase, request } from "../helpers.ts";
import { added, ASHA, passAll, standAll } from "./own-message-fixtures.ts";
import { changed } from "./wording-fixtures.ts";

const DEMO = "consultation_booked_v1";
const NEHA = "neha.kapoor@maneman.test";
const MOBILE = "9810004417";

interface Sent {
  payload: {
    template: {
      name: string;
      language: { code: string };
      to_and_components: { to: string[]; components: Record<string, { value: string }> }[];
    };
  };
}

let sent: Sent[];
let ops: App;

function opsWith(messaging: object = {}, answers = true): App {
  const { fetch } = fakeFetch({
    [SEND_URL]: ({ body }) => {
      sent.push(JSON.parse(body) as Sent);
      if (!answers) throw new DOMException("no answer", "TimeoutError");
      return json({ status: "success", hasError: false, request_id: "made-up" });
    },
  });
  const msg91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null, submitsWords: false };
  const settings = { messaging: { ...LOCAL_SETTINGS.messaging, enabled: true, msg91, ...messaging } };
  const provider = createMsg91Messaging(msg91, { fetch, log: createLogger({}) });
  return appFor("local", fakeDependencies({ fetch, messaging: provider }), settings, "ops");
}

const post = (path: string, body: object) =>
  request(ops, path, {
    method: "POST",
    headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const saveMobile = (mobile: string | null) => post("/api/staff/mobile", { email: NEHA, mobile });
const test = (changes: object = {}, message = DEMO) =>
  post(`/api/message-words/${message}/test`, { to: NEHA, language: "en", going_revision: null, ...changes });
const errorOf = async (response: Response) => {
  const { error } = await response.json<{ error: { code: string; fields?: string[] } }>();
  return [error.code, ...(error.fields ?? [])];
};
const mobileKept = () =>
  env.DB.prepare("SELECT mobile_e164 FROM staff WHERE email = ?1").bind(NEHA).first<string>("mobile_e164");
const addClient = (mobile: string) => aPerson({ id: "p-client", mobile_e164: mobile });
const countOf = (table: string) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n");

beforeEach(async () => {
  await markDatabase();
  sent = [];
  ops = opsWith();
  await env.DB.prepare("INSERT INTO staff (email, active, added_by, added_at) VALUES (?1, 1, 'owner', ?2)")
    .bind(NEHA, NOW.toISOString())
    .run();
});

describe("the mobile on a staff record", () => {
  it("is kept and taken off, audited without the number", async () => {
    const answer = await (await saveMobile(MOBILE)).json<{ people: { email: string; mobile: string | null }[] }>();
    expect(answer.people.find(({ email }) => email === NEHA)?.mobile).toBe(`+91${MOBILE}`);
    expect((await saveMobile(null)).status).toBe(200);
    expect(await mobileKept()).toBeNull();
    const { results } = await env.DB.prepare(
      "SELECT subject_id, detail FROM audit_log WHERE action = 'staff.mobile' ORDER BY id",
    ).all();
    expect(results).toEqual([
      { subject_id: NEHA, detail: JSON.stringify({ kept: true }) },
      { subject_id: NEHA, detail: JSON.stringify({ kept: false }) },
    ]);
  });

  it("is never a client's, by the number they sign in with or a second one", async () => {
    await addClient(`+91${MOBILE}`);
    await env.DB.prepare(
      "INSERT INTO second_numbers (mobile_e164, person_id, added_at) VALUES ('+919810004418', 'p-client', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    expect(await errorOf(await saveMobile(MOBILE))).toEqual(["number_in_use"]);
    expect(await errorOf(await saveMobile("9810004418"))).toEqual(["number_in_use"]);
    expect(await mobileKept()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM audit_log WHERE action = 'staff.mobile'").first()).toBeNull();
  });

  it("is refused for somebody not on the list", async () => {
    const answer = await post("/api/staff/mobile", { email: "nobody@maneman.test", mobile: MOBILE });
    expect(await errorOf(answer)).toEqual(["not_found"]);
  });
});

describe("a test of a message", () => {
  it("goes in the words going out, in the language chosen, and is in no chat and no count", async () => {
    await saveMobile(MOBILE);
    expect(await (await request(ops, "/api/step-testers")).json()).toEqual({ people: [NEHA] });
    const before = await Promise.all(["outbound_messages", "conversations", "chat_messages"].map(countOf));
    expect((await test()).status).toBe(204);
    expect((await test({ language: "hi" })).status).toBe(204);
    const said = sent.map(({ payload: { template } }) => [
      template.language.code,
      template.to_and_components[0]?.to,
      template.to_and_components[0]?.components.body_1?.value,
    ]);
    expect(said).toEqual([
      ["en", [`91${MOBILE}`], "Rohit"],
      ["hi", [`91${MOBILE}`], "Rohit"],
    ]);
    expect(await Promise.all(["outbound_messages", "conversations", "chat_messages"].map(countOf))).toEqual(before);
    const kept = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'message_words.test'").first<string>(
      "detail",
    );
    expect(kept).toContain(NEHA);
    expect(kept).not.toContain(MOBILE);
  });

  it("goes in the old words while the new ones wait, and never in ones changed since they were read", async () => {
    await saveMobile(MOBILE);
    const { message } = await (
      await request(ops, `/api/message-words/${DEMO}`)
    ).json<{ message: { going: { en: { text: string; buttons: { label: string }[] } } } }>();
    const { text, buttons } = message.going.en;
    await request(ops, `/api/message-words/${DEMO}`, {
      method: "PATCH",
      headers: { Origin: "https://maneman.test", "Content-Type": "application/json" },
      body: JSON.stringify({
        language: "en",
        text: changed(text, "en"),
        labels: buttons.map(({ label }) => label),
        revision: null,
        going_revision: null,
      }),
    });
    expect((await test()).status).toBe(204);
    expect(sent[0]?.payload.template.name).toMatch(/^consultation_booked_v\d+$/);
    expect(await errorOf(await test({ going_revision: crypto.randomUUID() }))).toEqual(["superseded"]);
    expect(sent).toHaveLength(1);
  });

  it("goes in the words ops wrote once WhatsApp has passed them, a copy's with the first's details", async () => {
    await saveMobile(MOBILE);
    const copy = await copyMessage(env.DB, { from: "visit_reminder_v1", name: "Reminder (copy)" }, ASHA);
    if (copy.outcome !== "copied") throw new Error(copy.outcome);
    const own = await added();
    await env.DB.prepare("UPDATE message_wordings SET name = 'words_' || substr(message, 5, 4)").run();
    await standAll(own, "with_whatsapp");
    await passAll(copy.id);
    const goingOf = async (id: string) => {
      const answer = await request(ops, `/api/message-words/${id}`);
      return (await answer.json<{ message: { going: { revision: string | null } } }>()).message.going.revision;
    };
    const tested = async (id: string) => test({ going_revision: await goingOf(id) }, id);
    expect(await errorOf(await tested(own))).toEqual(["template_awaiting"]);
    await passAll(own);
    expect((await tested(own)).status).toBe(204);
    expect((await tested(copy.id)).status).toBe(204);
    const filled = sent.map(({ payload: { template } }) =>
      Object.entries(template.to_and_components[0]?.components ?? {}).flatMap(([part, { value }]) =>
        part.startsWith("body_") ? [value] : [],
      ),
    );
    expect(filled).toEqual([["Rohit"], wordedSamplesOf("visit_reminder_v1", "en").slice(0, 5)]);
  });

  it("goes to nobody without a mobile, nobody switched off, and no client", async () => {
    expect(await errorOf(await test())).toEqual(["invalid_request", "to"]);
    await saveMobile(MOBILE);
    await env.DB.prepare("UPDATE staff SET active = 0").run();
    expect(await errorOf(await test())).toEqual(["invalid_request", "to"]);
    await env.DB.prepare("UPDATE staff SET active = 1").run();
    await addClient(`+91${MOBILE}`);
    expect(await errorOf(await test())).toEqual(["number_in_use"]);
    expect(sent).toEqual([]);
  });

  it("is told as unconfirmed where WhatsApp never answered, sent once, and is in the log as that", async () => {
    await saveMobile(MOBILE);
    ops = opsWith({}, false);
    const answer = await test();
    expect([answer.status, await errorOf(answer)]).toEqual([504, ["unconfirmed"]]);
    expect(sent).toHaveLength(1);
    const { results } = await env.DB.prepare("SELECT detail FROM audit_log WHERE action = 'message_words.test'").all<{
      detail: string;
    }>();
    expect(results.map(({ detail }) => JSON.parse(detail) as unknown)).toMatchObject([
      { to: NEHA, language: "en", delivery: "unconfirmed" },
    ]);
  });

  it("keeps to staging's list, waits for messages to be on, and leaves a locked message alone", async () => {
    await saveMobile(MOBILE);
    expect(await errorOf(await test({}, "login_code_v1"))).toEqual(["not_changeable"]);
    ops = opsWith({ allowlist: ["+919810009999"] });
    expect(await errorOf(await test())).toEqual(["not_ready"]);
    ops = opsWith({ enabled: false });
    expect(await errorOf(await test())).toEqual(["whatsapp_unavailable"]);
    expect(sent).toEqual([]);
  });
});
