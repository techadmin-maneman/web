// WhatsApp's templates as rows (docs/decisions/0435-whatsapp-templates-in-the-database.md): every one goes to MSG91 as the
// code's text of it would, to the byte; a sent message keeps the version it went as; and rows missing, broken or
// unreadable leave nothing unsent, send nothing twice, and are told of once. NOW is Monday 21 September 2026, 12 noon in
// India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  APPROVED_TEMPLATES,
  AWAITING_APPROVAL,
  approvedTemplate,
  inForce,
  NEXT_VERSION,
  SUBMITTED_TEMPLATES,
  type ApprovedTemplate,
  versionsOf,
} from "../../../src/config/approved-templates.ts";
import { HINDI_APPROVED } from "../../../src/config/hindi-templates.ts";
import { isKnownTemplate, TEMPLATES, type TemplateName } from "../../../src/config/message-templates.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import { awaitingOf, templateToSend } from "../../../src/domain/messages/template-rows.ts";
import { visitMessage, type VisitMessageKind } from "../../../src/domain/messages/visit-messages.ts";
import type { SendResult } from "../../../src/providers/messaging/index.ts";
import { createMsg91Messaging, SEND_URL } from "../../../src/providers/messaging/msg91.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { sendContent } from "../../../src/queues/send-content.ts";
import { aConsent, aPerson, aTechnician, aVisit, dropTemplates, markTemplate } from "../fixtures/index.ts";
import { captureLogs, fakeDependencies, fakeFetch, json, markDatabase, NOW } from "../basics.ts";
import { config, log, PERSON, THURSDAY_NOON, VISIT } from "./visit-messages-fixtures.ts";

const MOBILE = "+919810000001";
const MSG91 = { authKey: "key", integratedNumber: "919800000000", webhookToken: null };
/** As many params as any message has, each different, so one in another's place shows. */
const PARAMS = Array.from({ length: 12 }, (_, index) => `param ${String(index + 1)}`);
const FILL = { params: PARAMS, picture: true, stopLink: true };
const LANGUAGES: readonly ChatLanguage[] = ["en", "hi"];

/** Every message the code can send by template, but the login code: a next version is reached from its first. */
const MESSAGES = APPROVED_TEMPLATES.map(({ name }) => name).filter(
  (name) => name !== "login_code_v1" && !Object.values(NEXT_VERSION).includes(name),
);

beforeEach(async () => {
  await markDatabase();
  captureLogs();
});

/** What MSG91 is asked for one message: the request whole, its headers and its body as sent. */
async function requestOf(template: TemplateName, language: ChatLanguage, form?: ApprovedTemplate) {
  const http = fakeFetch({ [SEND_URL]: () => json({ hasError: false, status: "success", request_id: "req-1" }) });
  const result = await createMsg91Messaging(MSG91, { fetch: http.fetch, log }).send({
    to: MOBILE,
    template,
    params: PARAMS,
    language,
    media: { url: "https://x.test/r.png", type: "image/png" },
    stopLink: "https://maneman.in/stop#a1b2c3",
    ...(form === undefined ? {} : { form }),
  });
  expect(result).toEqual({ ok: true, providerMessageId: "req-1" });
  expect(http.calls).toHaveLength(1);
  const [call] = http.calls;
  return { url: call?.url, headers: [...(call?.headers ?? [])], body: call?.body };
}

const fromTheRows = (message: TemplateName, deps = fakeDependencies(), fill = FILL) =>
  templateToSend({ db: env.DB, alertOnce: deps.alertOnce, log }, message, fill);

describe("the rows against the code's templates", () => {
  it.each(MESSAGES)("%s goes to MSG91 as the code's would, in both languages", async (message) => {
    const deps = fakeDependencies();
    const { name, approved, forms } = await fromTheRows(message, deps);
    expect(deps.alerts).toEqual([]);
    expect({ name, approved }).toEqual({ name: inForce(message), approved: !AWAITING_APPROVAL.has(name) });
    for (const language of LANGUAGES) {
      const code = language === "en" || HINDI_APPROVED.has(name) ? approvedTemplate(name, language) : null;
      expect(forms[language], language).toEqual(code);
      if (forms[language] === null) continue;
      expect(await requestOf(name, language, forms[language]), language).toEqual(await requestOf(name, language));
    }
  });

  const CHAINS = MESSAGES.map((message) => ({ message, versions: versionsOf(message) }));

  it.each(CHAINS.filter(({ versions }) => versions.length > 1))(
    "$message goes as the version before while the newer ones wait for WhatsApp",
    async ({ message, versions }) => {
      for (const before of versions.slice(0, -1).toReversed()) {
        await markTemplate("awaiting", versions[versions.indexOf(before) + 1] ?? message);
        const deps = fakeDependencies();
        const { name, approved, forms } = await fromTheRows(message, deps);
        expect(deps.alerts).toEqual([]);
        expect({ name, approved, form: forms.en }).toEqual({
          name: before,
          approved: true,
          form: approvedTemplate(before),
        });
      }
    },
  );

  it("hold every text the code has, whether or not it goes today, no other, and never the login code's", async () => {
    const { results } = await env.DB.prepare(
      `SELECT v.name, t.language, v.category, t.body, t.takes, v.image_header, t.buttons, t.status
       FROM message_template_texts t JOIN message_template_versions v ON v.name = t.name`,
    ).all<Record<"name" | "language" | "takes" | "buttons", string>>();
    const rows = results.map(({ takes, buttons, ...row }) => ({
      ...row,
      takes: JSON.parse(takes) as unknown,
      buttons: JSON.parse(buttons) as unknown,
    }));
    const texts = LANGUAGES.flatMap((language) => SUBMITTED_TEMPLATES[language])
      .filter(({ name }) => name !== "login_code_v1")
      .map(({ imageHeader, ...text }) => {
        const approved = text.language === "en" ? !AWAITING_APPROVAL.has(text.name) : HINDI_APPROVED.has(text.name);
        return { ...text, image_header: imageHeader ? 1 : 0, status: approved ? "approved" : "awaiting" };
      });
    const byText = (a: { name: string; language: string }, b: { name: string; language: string }) =>
      `${a.name} ${a.language}` < `${b.name} ${b.language}` ? -1 : 1;
    expect(rows.sort(byText)).toEqual(texts.sort(byText));
  });

  it("say which wait for WhatsApp as the code does, and the code says where they do not", async () => {
    const awaiting = new Set([...AWAITING_APPROVAL].filter((name) => MESSAGES.includes(name)));
    expect(await awaitingOf(env.DB, MESSAGES)).toEqual(awaiting);
    await env.DB.prepare("UPDATE message_template_texts SET status = 'paused'").run();
    expect(await awaitingOf(env.DB, MESSAGES)).toEqual(awaiting);
    await env.DB.prepare("DELETE FROM message_template_texts").run();
    expect(await awaitingOf(env.DB, MESSAGES)).toEqual(awaiting);
    await dropTemplates();
    expect(await awaitingOf(env.DB, MESSAGES)).toEqual(awaiting);
  });

  it("wait for WhatsApp by their English, whatever it says of their Hindi", async () => {
    await markTemplate("awaiting", "consultation_soon_v1", "en");
    expect(await awaitingOf(env.DB, ["consultation_soon_v1"])).toEqual(new Set(["consultation_soon_v1"]));
    expect(await fromTheRows("consultation_soon_v1")).toMatchObject({ approved: false });
  });

  it("give the first version where WhatsApp has approved none", async () => {
    for (const version of versionsOf("consultation_booked_v1")) await markTemplate("awaiting", version);
    expect(await fromTheRows("consultation_booked_v1")).toMatchObject({
      name: "consultation_booked_v1",
      approved: false,
    });
  });

  it("give no Hindi while the version in force has none approved, though the one before it has", async () => {
    await markTemplate("awaiting", "consultation_booked_v3", "hi");
    const { name, forms } = await fromTheRows("consultation_booked_v1");
    expect({ name, hindi: forms.hi }).toEqual({ name: "consultation_booked_v3", hindi: null });
  });

  it("are not asked for a template never submitted to WhatsApp, which has none", async () => {
    const unsubmitted = Object.keys(TEMPLATES)
      .filter(isKnownTemplate)
      .filter((name) => approvedTemplate(name) === null);
    expect(unsubmitted).not.toEqual([]);
    const deps = fakeDependencies();
    for (const name of unsubmitted) expect((await fromTheRows(name, deps)).forms).toEqual({ en: null, hi: null });
    expect(deps.alerts).toEqual([]);
  });

  it("are not blamed for a message that lacks what the code's text asks for too", async () => {
    const deps = fakeDependencies();
    await fromTheRows("consultation_booked_v1", deps, { ...FILL, params: [] });
    expect(deps.alerts).toEqual([]);
  });

  it("give the code's text where their Hindi alone asks for what the message lacks", async () => {
    await env.DB.prepare(
      "UPDATE message_template_texts SET takes = '[1,3,99]' WHERE name = 'consultation_booked_v3' AND language = 'hi'",
    ).run();
    const deps = fakeDependencies();
    const { forms } = await fromTheRows("consultation_booked_v1", deps);
    expect(forms.hi).toEqual(approvedTemplate("consultation_booked_v3", "hi"));
    expect(deps.alerts).toHaveLength(1);
  });

  it("give the code's text where a promotional one has lost its button that stops messages", async () => {
    await env.DB.prepare(
      `UPDATE message_template_texts SET buttons = '[{"kind":"app","label":"Open the app"}]' WHERE name = 'cohort_app_v1'`,
    ).run();
    const deps = fakeDependencies();
    const { forms } = await fromTheRows("cohort_app_v1", deps);
    expect(forms.en).toEqual(approvedTemplate("cohort_app_v1"));
    expect(deps.alerts).toEqual([expect.stringContaining("cohort_app_v1 in English has lost its stop button")]);
  });

  it.each([
    ["status = 'paused'", "consultation_booked_v3 is broken (status: "],
    ["buttons = '[{'", "consultation_booked_v3 is broken (buttons: not JSON). Meanwhile its messages use"],
    [
      "takes = '[1]'",
      "consultation_booked_v3 is broken (its text and its params do not match). Meanwhile its messages use",
    ],
  ])("tell ops what is wrong where %s", async (change, told) => {
    await env.DB.prepare(`UPDATE message_template_texts SET ${change} WHERE name = 'consultation_booked_v3'`).run();
    const deps = fakeDependencies();
    await fromTheRows("consultation_booked_v1", deps);
    expect(deps.alerts).toEqual([expect.stringContaining(told)]);
  });

  it("tell ops which language's text is gone", async () => {
    await env.DB.prepare("DELETE FROM message_template_texts WHERE language = 'hi'").run();
    const deps = fakeDependencies();
    await fromTheRows("consultation_booked_v1", deps);
    expect(deps.alerts).toEqual([expect.stringContaining("consultation_booked_v1 in Hindi has no row")]);
  });
});

describe("a message sent through MSG91", () => {
  beforeEach(async () => {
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

  /** The dependencies a send has, and each request MSG91 is asked, by body. */
  function sending(answer: () => Response = () => json({ hasError: false, status: "success", request_id: "req-1" })) {
    const http = fakeFetch({ [SEND_URL]: answer });
    const deps = fakeDependencies({ messaging: createMsg91Messaging(MSG91, { fetch: http.fetch, log }) });
    return { deps, bodies: () => http.calls.map((call) => call.body) };
  }

  /** A message about the demo queued, its confirmation unless said, and sent as often as the queue hands it over. */
  async function confirm(
    deps: ReturnType<typeof fakeDependencies>,
    times = 1,
    kind: VisitMessageKind = "consultation_confirmation",
  ): Promise<string> {
    const { id, statement } = visitMessage(env.DB, { personId: PERSON, appointmentId: VISIT, kind, now: NOW });
    await statement.run();
    for (let time = 0; time < times; time += 1) {
      await sendMessage({ db: env.DB, config: config({ msg91: MSG91 }), deps, log, messageId: id });
    }
    return id;
  }

  const kept = (id: string) =>
    env.DB.prepare("SELECT state, template_version FROM outbound_messages WHERE id = ?1").bind(id).first();
  const openAlerts = async () =>
    (await env.DB.prepare("SELECT key, count FROM alerts WHERE resolved_at IS NULL").all()).results;

  it("goes in the text of its rows, and keeps the version it went as", async () => {
    await env.DB.prepare(
      "UPDATE message_template_texts SET body = 'Hi {{1}}.', takes = '[1]' WHERE name = 'consultation_booked_v3'",
    ).run();
    const { deps, bodies } = sending();
    const id = await confirm(deps);
    expect(JSON.parse(bodies()[0] ?? "")).toMatchObject({
      payload: {
        template: {
          name: "consultation_booked_v3",
          to_and_components: [{ components: { body_1: { type: "text", value: "Rohit" } } }],
        },
      },
    });
    expect(await kept(id)).toEqual({ state: "sent", template_version: "consultation_booked_v3" });
    expect(await env.DB.prepare("SELECT text FROM outbound_messages WHERE id = ?1").bind(id).first("text")).toBe(
      "Hi Rohit.",
    );
  });

  it.each([
    ["whole", "'Hi.', '[]', '[]'"],
    ["one this code would call broken", "'', '[1]', '[{'"],
  ])("goes in the text of its rows beside a newer release's version, %s, and ops hear nothing", async (_what, text) => {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE message_template_texts SET body = 'Hi {{1}}.', takes = '[1]' WHERE name = 'consultation_booked_v3'",
      ),
      env.DB.prepare(
        "INSERT INTO message_template_versions VALUES ('consultation_booked_v9', 'consultation_booked_v1', 9, 'utility', 0)",
      ),
      env.DB.prepare(`INSERT INTO message_template_texts VALUES ('consultation_booked_v9', 'en', ${text}, 'approved')`),
    ]);
    const { deps } = sending();
    const id = await confirm(deps);
    expect(await kept(id)).toEqual({ state: "sent", template_version: "consultation_booked_v3" });
    expect(await env.DB.prepare("SELECT text FROM outbound_messages WHERE id = ?1").bind(id).first("text")).toBe(
      "Hi Rohit.",
    );
    expect(await openAlerts()).toEqual([]);
  });

  it("is skipped while WhatsApp has approved no version of it", async () => {
    for (const version of versionsOf("consultation_booked_v1")) await markTemplate("awaiting", version);
    const { deps, bodies } = sending();
    expect(await kept(await confirm(deps))).toEqual({ state: "skipped", template_version: null });
    expect(bodies()).toEqual([]);
  });

  it.each([
    ["the text's row is gone", "DELETE FROM message_template_texts WHERE name = 'consultation_booked_v3'"],
    ["its Hindi alone is gone", "DELETE FROM message_template_texts WHERE language = 'hi'"],
    ["its text is empty", "UPDATE message_template_texts SET body = '', takes = '[]'"],
    ["its buttons are not JSON", "UPDATE message_template_texts SET buttons = '[{'"],
    ["its status is no word we know", "UPDATE message_template_texts SET status = 'paused'"],
    ["its text uses a variable it does not take", "UPDATE message_template_texts SET takes = '[1]'"],
    [
      "it takes a param its text does not use",
      "UPDATE message_template_texts SET takes = json_insert(takes, '$[#]', 1)",
    ],
    ["its text skips a number", "UPDATE message_template_texts SET body = REPLACE(body, '{{1}}', '{{9}}')"],
    ["it asks for a picture the message has not", "UPDATE message_template_versions SET image_header = 1"],
    [
      "its button opens a param the message lacks",
      `UPDATE message_template_texts SET buttons = '[{"kind":"link","label":"Open","param":99}]'`,
    ],
    [
      "its button stops messages, and the message has no such link",
      `UPDATE message_template_texts SET buttons = '[{"kind":"stop","label":"Stop"}]'`,
    ],
    ["it takes a param the message lacks", "UPDATE message_template_texts SET takes = REPLACE(takes, '[1', '[99')"],
  ])("goes once in the code's text where %s, and ops are told once", async (_what, breakIt) => {
    const asBefore = sending();
    await confirm(asBefore.deps);
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await env.DB.batch(breakIt.split(";").map((statement) => env.DB.prepare(statement)));

    const { deps, bodies } = sending();
    const first = await confirm(deps, 2);
    expect(bodies()).toEqual(asBefore.bodies());
    expect(await kept(first)).toEqual({ state: "sent", template_version: "consultation_booked_v3" });
    await env.DB.prepare("DELETE FROM outbound_messages").run();
    await confirm(deps);
    expect(bodies()).toHaveLength(2);
    expect(await openAlerts()).toEqual([{ key: "template_rows:consultation_booked_v1", count: 2 }]);
    expect(deps.alerts).toHaveLength(1);
    expect(deps.alerts[0]).toContain("consultation_booked_v1");
  });

  it("goes once in the code's text where the rows cannot be read, one alert for every template", async () => {
    await dropTemplates();
    const { deps, bodies } = sending();
    const id = await confirm(deps, 2);
    expect(bodies()).toHaveLength(1);
    expect(await kept(id)).toEqual({ state: "sent", template_version: "consultation_booked_v3" });
    await fromTheRows("visit_moved_v1", deps);
    expect(await openAlerts()).toEqual([{ key: "template_rows:all", count: 2 }]);
    expect(deps.alerts).toEqual([expect.stringContaining("they could not be read. Meanwhile every message uses")]);
  });

  it.each([
    ["no text has a row", "DELETE FROM message_template_texts"],
    ["no version has one", "DELETE FROM message_template_texts; DELETE FROM message_template_versions"],
  ])("goes once in the code's text where %s, one alert for every template", async (_what, empty) => {
    await env.DB.batch(empty.split(";").map((statement) => env.DB.prepare(statement)));
    const { deps, bodies } = sending();
    const id = await confirm(deps, 2);
    expect(bodies()).toHaveLength(1);
    expect(await kept(id)).toEqual({ state: "sent", template_version: "consultation_booked_v3" });
    await fromTheRows("visit_moved_v1", deps);
    expect(await openAlerts()).toEqual([{ key: "template_rows:all", count: 2 }]);
    expect(deps.alerts).toEqual([expect.stringContaining("they are empty. Meanwhile every message uses")]);
  });

  it("goes once where the rows cannot be read, though its words turn on what WhatsApp has approved", async () => {
    await env.DB.prepare("UPDATE appointments SET window_start = '2026-09-22T06:30:00.000Z' WHERE id = ?1")
      .bind(VISIT)
      .run();
    await dropTemplates();
    const { deps, bodies } = sending();
    const id = await confirm(deps, 2, "visit_reminder");
    expect(bodies()).toHaveLength(1);
    expect(await kept(id)).toEqual({ state: "sent", template_version: "visit_reminder_questions_v1" });
    expect(await openAlerts()).toEqual([{ key: "template_rows:all", count: 1 }]);
  });

  it("goes in the code's text where ops cannot be told of its rows either", async () => {
    await env.DB.prepare("DELETE FROM message_template_texts").run();
    const { deps, bodies } = sending();
    const alertOnce = () => Promise.reject(new Error("D1_ERROR: Network connection lost."));
    await confirm({ ...deps, alertOnce });
    expect(bodies()).toHaveLength(1);
  });

  it("keeps no version until it has gone", async () => {
    const { deps } = sending(() => new Response("busy", { status: 503 }));
    expect(await kept(await confirm(deps))).toEqual({ state: "queued", template_version: null });
  });

  it("keeps none where it went as a message with buttons in the chat", async () => {
    const went: SendResult = { ok: true, providerMessageId: "wa-1" };
    const deps = fakeDependencies({
      messaging: {
        send: () => Promise.reject(new Error("its template was not needed")),
        buttons: () => Promise.resolve(went),
        connection: () => Promise.resolve({ open: true }),
      },
    });
    const handed = await sendContent(deps, MOBILE, {
      template: "tryon_result_v3",
      params: ["Rohit", "https://maneman.in/book"],
      inChat: { text: "Your look", buttons: { kind: "replies", replies: [{ id: "book", title: "Book" }] } },
    });
    expect(handed).toMatchObject({ result: went, templateVersion: null });
  });
});
