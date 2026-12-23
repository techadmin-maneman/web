// What a client is sent once ops have given a message new words (docs/decisions/0442-new-wording-goes-to-whatsapp.md):
// the old ones until WhatsApp has passed both languages, then the new under their own name; and the code's text, told of
// once, where the new ones cannot go. NOW is Monday 21 September 2026, 12 noon in India. All made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { approvedTemplate, inForce } from "../../../src/config/approved-templates.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import { awaitingOf, templateToSend } from "../../../src/domain/messages/template-rows.ts";
import { visitMessage } from "../../../src/domain/messages/visit-messages.ts";
import { createMsg91Messaging, SEND_URL } from "../../../src/providers/messaging/msg91.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { captureLogs, fakeDependencies, fakeFetch, json, markDatabase, NOW } from "../basics.ts";
import { aChat, aConsent, aPerson, aTechnician, aVisit, markTemplate } from "../fixtures/index.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";

const DEMO: TemplateName = "consultation_booked_v1";
const COHORT: TemplateName = "cohort_app_v1";
const MOBILE = "+919810000001";
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
const STOP = '[{"kind":"stop","label":"Stop messages"}]';

interface Words {
  readonly message?: TemplateName;
  readonly version?: number;
  readonly en?: string;
  readonly hi?: string;
  readonly category?: string;
  readonly buttons?: string;
  readonly takes?: string;
}

/** A version of a message's new words, each language where WhatsApp has it; its name is the message's and the version. */
async function words(given: Words = {}): Promise<string> {
  const { message = DEMO, version = 1, en = "passed", hi = "passed", category = "utility" } = given;
  const { buttons = "[]", takes = "[1]" } = given;
  const name = `${message}_w${String(version)}_abc`;
  const text = (language: string, body: string, status: string) =>
    env.DB.prepare(
      `INSERT INTO message_wording_texts (wording_id, language, body, takes, buttons, status)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)`,
    ).bind(name, language, body, takes, buttons, status);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO message_wordings (id, message, version, name, category, image_header, revision, created_at)
       VALUES (?1, ?2, ?3, ?1, ?4, 0, ?1, ?5)`,
    ).bind(name, message, version, category, NOW.toISOString()),
    text("en", `New ${String(version)}, {{1}}.`, en),
    text("hi", `नया ${String(version)}, {{1}}.`, hi),
  ]);
  return name;
}

beforeEach(async () => {
  await markDatabase();
  captureLogs();
  await aTechnician({ id: "t1" });
  await aPerson({ id: PERSON, mobile_e164: MOBILE });
  await aConsent(PERSON);
  await aVisit({
    id: VISIT,
    person_id: PERSON,
    type: "consultation",
    window_start: THURSDAY_NOON,
    technician_id: "t1",
  });
});

/** The demo's message queued and sent through MSG91: the template it was asked for, what the chat keeps, the alerts. */
async function sent({ inHindi = false, msg91 = true } = {}) {
  if (inHindi) await aChat({ mobile_e164: MOBILE, language: "hi", last_inbound_at: NOW.toISOString() });
  const http = fakeFetch({ [SEND_URL]: () => json({ hasError: false, status: "success", request_id: "req-1" }) });
  const deps = fakeDependencies(msg91 ? { messaging: createMsg91Messaging(MSG91, { fetch: http.fetch, log }) } : {});
  const { id, statement } = visitMessage(env.DB, {
    personId: PERSON,
    appointmentId: VISIT,
    kind: "consultation_confirmation",
    now: NOW,
  });
  await statement.run();
  const settings = config(msg91 ? { msg91: MSG91 } : {});
  await sendMessage({ db: env.DB, config: settings, deps, log, messageId: id });
  const asked = http.calls.map(({ body }) => {
    const { payload } = JSON.parse(body) as {
      payload: { template: { name: string; language: { code: string } } };
    };
    return [payload.template.name, payload.template.language.code];
  });
  const kept = await env.DB.prepare("SELECT state, text, template_version AS version FROM outbound_messages").first<{
    state: string;
    text: string;
    version: string;
  }>();
  return { asked, kept, alerts: deps.alerts };
}

describe("a message ops gave new words", () => {
  it.each([
    ["a draft", { en: "draft", hi: "draft" }],
    ["with WhatsApp", { en: "with_whatsapp", hi: "with_whatsapp" }],
    ["passed in English alone", { hi: "with_whatsapp" }],
    ["passed in Hindi alone", { en: "refused" }],
    ["filed as promotional", { en: "promotional", hi: "promotional" }],
  ])("goes in the old ones while they are %s", async (_what, given) => {
    await words(given);
    const { asked, alerts } = await sent();
    expect(asked).toEqual([[inForce(DEMO), "en"]]);
    expect(alerts).toEqual([]);
  });

  it("goes in the new ones, by their own name, once both have passed", async () => {
    const name = await words();
    const { asked, kept } = await sent();
    expect(asked).toEqual([[name, "en"]]);
    expect(kept).toEqual({ state: "sent", text: "New 1, Rohit.", version: name });
  });

  it("goes in the new Hindi to someone who reads it", async () => {
    const name = await words();
    const { asked, kept } = await sent({ inHindi: true });
    expect(asked).toEqual([[name, "hi"]]);
    expect(kept?.text).toBe("नया 1, Rohit.");
  });

  it("goes in the newest version that has passed, not one that waits", async () => {
    await words({ version: 1 });
    const second = await words({ version: 2 });
    await words({ version: 3, hi: "with_whatsapp" });
    expect((await sent()).asked).toEqual([[second, "en"]]);
  });

  it("goes in the version before where ops let the newest go, and in the old ones where they let go of both", async () => {
    const first = await words({ version: 1 });
    const second = await words({ version: 2 });
    const letGo = (name: string) =>
      env.DB.prepare("UPDATE message_wordings SET let_go_at = ?1 WHERE id = ?2").bind(NOW.toISOString(), name).run();
    await letGo(second);
    expect((await sent()).asked).toEqual([[first, "en"]]);
    await letGo(first);
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    expect((await sent()).asked).toEqual([[inForce(DEMO), "en"]]);
  });

  it("goes in them though WhatsApp never approved the ones before", async () => {
    await markTemplate("awaiting", "consultation_booked_v1");
    await markTemplate("awaiting", "consultation_booked_v2");
    expect(await awaitingOf(env.DB, [DEMO, COHORT])).toEqual(new Set([DEMO]));
    const name = await words();
    expect(await awaitingOf(env.DB, [DEMO, COHORT])).toEqual(new Set());
    expect((await sent()).asked).toEqual([[name, "en"]]);
    await env.DB.prepare("UPDATE message_wordings SET let_go_at = ?1").bind(NOW.toISOString()).run();
    expect(await awaitingOf(env.DB, [DEMO, COHORT])).toEqual(new Set([DEMO]));
  });

  it("goes in the old ones over the bridge, which waits for no approval", async () => {
    await words();
    const { kept } = await sent({ msg91: false });
    expect(kept).toMatchObject({ state: "sent", version: inForce(DEMO) });
  });
});

describe("new words that cannot go", () => {
  it.each([
    ["ask for what the message lacks", { takes: "[99]" }],
    ["cannot be read", { takes: "[" }],
    ["promote with no stop button", { category: "marketing" }],
  ])("leave the message to go once in the code's text where they %s, and ops told", async (_what, given) => {
    await words(given);
    const { asked, alerts } = await sent();
    expect(asked).toEqual([[inForce(DEMO), "en"]]);
    expect(alerts).toHaveLength(1);
  });

  it("promote only with the stop button in each language", async () => {
    const send = () =>
      templateToSend({ db: env.DB, alertOnce: fakeDependencies().alertOnce, log }, COHORT, {
        params: ["Rohit"],
        picture: false,
        stopLink: true,
      });
    const name = await words({ message: COHORT, category: "marketing", buttons: STOP });
    expect((await send()).worded?.en.name).toBe(name);
    await env.DB.prepare("UPDATE message_wording_texts SET buttons = '[]' WHERE language = 'hi'").run();
    const { worded, forms } = await send();
    expect(worded).toBeNull();
    expect(forms.en).toEqual(approvedTemplate(COHORT));
  });
});
