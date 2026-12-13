// The questions before a visit inside WhatsApp (src/domain/whatsapp/questions-in-chat.ts and questions-form.ts;
// docs/decisions/0385-the-questions-before-a-visit.md): Answer here pressed on the evening's message, through MSG91's
// webhook, and the form it opens, through WhatsApp's. NOW is Monday 21 September 2026, noon in India. Every name and
// number here is made up.

import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../../../src/config/settings.ts";
import { latestProfile, recordFromClient, versionsOf } from "../../../src/domain/clients/hair-profiles.ts";
import { visitMessage } from "../../../src/domain/messages/visit-messages.ts";
import { holderOf } from "../../../src/domain/whatsapp/form-token.ts";
import type { ButtonsMessage, MessagingProvider, SendResult } from "../../../src/providers/messaging/index.ts";
import { aHairProfile, aPerson, aVisit } from "../fixtures/index.ts";
import {
  appFor,
  captureLogs,
  fakeDependencies,
  fakeQueue,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { formsOn, MOBILE, newLock, press, says, tokenFor, type Lock } from "./form-fixtures.ts";

const PERSON = "11111111-1111-4111-8111-111111111111";
const VISIT = "22222222-2222-4222-8222-222222222221";
const ALL = { ask_stage: true, ask_remedies: true, ask_skin: true };
const ANSWERS = {
  step: "answers",
  stage: "V",
  remedies: ["minoxidil", "other"],
  skin: " Latex brings me out in a rash ",
};
const SENT = { screen: "SENT", data: {} };
const LINK = { kind: "link", title: "Answer in the app", url: "http://app.localhost:4322/questions" };
const TEXT = "A few questions, so your technician can prepare.";

let lock: Lock;
let logs: ReturnType<typeof captureLogs>;
let sent: ButtonsMessage[];
let replies: string[];
let formRefused: Extract<SendResult, { ok: false }> | null;

beforeAll(async () => {
  lock = await newLock();
});

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  sent = [];
  replies = [];
  formRefused = null;
  await aPerson({ id: PERSON, mobile_e164: MOBILE, contactable: 1 });
  await aVisit({ id: VISIT, person_id: PERSON, type: "consultation" });
});

/** The evening's message, gone to the client: the questions' own, or the reminder that asks them. */
async function asked(kind: "hair_questions" | "visit_reminder" = "hair_questions"): Promise<void> {
  const message = visitMessage(env.DB, { personId: PERSON, appointmentId: VISIT, kind, now: NOW });
  await message.statement.run();
  await env.DB.prepare("UPDATE outbound_messages SET state = 'sent'").run();
}

const messaging = (): MessagingProvider => ({
  send: () => Promise.resolve({ ok: true, providerMessageId: "wa-template" }),
  connection: () => Promise.resolve({ open: true }),
  reply: (_to, text) => {
    replies.push(text);
    return Promise.resolve({ ok: true, providerMessageId: `wa-reply-${String(replies.length)}` });
  },
  buttons: (_to, message): Promise<SendResult> => {
    sent.push(message);
    const refused = message.buttons.kind === "form" ? formRefused : null;
    return Promise.resolve(refused ?? { ok: true, providerMessageId: `wa-${String(sent.length)}` });
  },
});

type Msg91 = NonNullable<Settings["messaging"]["msg91"]>;
const withForms = (forms: Msg91["forms"]): Msg91 => ({ ...formsOn(lock), forms });

/** A message of theirs, as MSG91 posts it. */
const arrives = (fields: object, msg91: Msg91 = formsOn(lock), enabled = true) =>
  request(
    appFor("local", fakeDependencies({ messaging: messaging() }), {
      messaging: { ...LOCAL_SETTINGS.messaging, enabled, msg91 },
    }),
    "/api/hooks/msg91",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${msg91.webhookToken ?? ""}` },
      body: JSON.stringify({ customerNumber: MOBILE.slice(1), uuid: crypto.randomUUID(), direction: "0", ...fields }),
    },
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue() },
  );

/** Answer here, pressed, as WhatsApp reports a template's reply. */
const pressesAnswer = (words = "Answer here", msg91?: Msg91) =>
  arrives({ contentType: "button", button: JSON.stringify({ payload: words, text: words }) }, msg91);

const chat = async () =>
  (await env.DB.prepare("SELECT direction, text, menu, delivery FROM chat_messages ORDER BY sent_at").all()).results;
const chatState = async () =>
  (await env.DB.prepare("SELECT state FROM conversations").first<{ state: string }>())?.state ?? null;

describe("Answer here", () => {
  it("sends the form, with a token that names their number, and asks nothing of Care", async () => {
    await asked();
    await pressesAnswer();
    expect(sent).toEqual([
      {
        text: `${TEXT}\nOn a computer? app.localhost:4322/questions`,
        buttons: {
          kind: "form",
          title: "Answer",
          formId: "questions-en",
          token: expect.any(String) as string,
          screen: "QUESTIONS",
          data: ALL,
        },
      },
    ]);
    const { buttons } = sent[0] ?? {};
    const token = buttons?.kind === "form" ? buttons.token : "";
    const holder = await holderOf(LOCAL_SETTINGS.tryon.linkSigningKey, token, NOW);
    expect(holder).toEqual({ form: "questions", mobileE164: MOBILE, language: "en" });
    expect(await chat()).toMatchObject([
      { direction: "in", menu: "questions" },
      { direction: "out", menu: "questions", delivery: "sent" },
    ]);
    expect(await chatState()).toBe("closed");
    expect(replies).toEqual([]);
  });

  it("asks only what we do not have", async () => {
    await asked();
    await aHairProfile(PERSON, { norwood_stage: "IV" });
    await pressesAnswer();
    expect(sent[0]?.buttons).toMatchObject({ data: { ask_stage: false, ask_remedies: true, ask_skin: true } });
  });

  it("is answered from the visit's reminder too, which asks them", async () => {
    await asked("visit_reminder");
    await pressesAnswer();
    expect(sent[0]?.buttons).toMatchObject({ kind: "form", data: ALL });
  });

  it("is only words where the reminder was of a visit they are not asked before", async () => {
    await env.DB.prepare("UPDATE appointments SET type = 'service'").run();
    await asked("visit_reminder");
    await pressesAnswer();
    expect(sent).toEqual([]);
    expect(await chatState()).toBe("open");
  });

  it("sends Hindi's form from Hindi's button", async () => {
    await asked();
    await pressesAnswer("यहीं जवाब दें");
    expect(sent[0]?.buttons).toMatchObject({ title: "जवाब दें", formId: "questions-hi" });
  });

  it.each([
    ["before the form is published", () => ({ ...formsOn(lock).forms, questions: null })],
    ["without the forms' secrets", () => null],
  ])("sends the app's page %s", async (_, forms) => {
    await asked();
    await pressesAnswer("Answer here", withForms(forms() as Msg91["forms"]));
    expect(sent).toEqual([{ text: TEXT, buttons: LINK }]);
  });

  it("sends the app's page where WhatsApp refuses the form, and nothing after one that may have gone", async () => {
    await asked();
    formRefused = { ok: false, transient: false, detail: "no such form" };
    await pressesAnswer();
    expect(sent.map(({ buttons }) => buttons.kind)).toEqual(["form", "link"]);
    formRefused = { ok: false, transient: false, unconfirmed: true, detail: "no reply in time" };
    await pressesAnswer();
    expect(sent.map(({ buttons }) => buttons.kind)).toEqual(["form", "link", "form"]);
  });

  it("thanks a client we have every answer from", async () => {
    await asked();
    await recordFromClient(env.DB, PERSON, { stage: "V", remedies: ["none"], skinAndAllergies: null }, NOW);
    await pressesAnswer();
    expect(replies).toEqual(["Thank you. We have all we need."]);
    expect(sent).toEqual([]);
    expect(await chat()).toMatchObject([{ menu: "questions" }, { direction: "out", menu: "no_questions" }]);
  });

  it("is named in the Care inbox, as each answer to it is", async () => {
    await asked();
    await pressesAnswer();
    await recordFromClient(env.DB, PERSON, { stage: "V", remedies: ["none"], skinAndAllergies: null }, NOW);
    await pressesAnswer();
    const ops = appFor("local", fakeDependencies(), {}, "ops");
    const { id } = (await env.DB.prepare("SELECT id FROM conversations").first<{ id: string }>()) ?? { id: "" };
    const thread = await request(ops, `/api/conversations/${id}`);
    const { items } = await thread.json<{ items: { button?: string; message?: string }[] }>();
    expect(items.map(({ button, message }) => button ?? message).sort()).toEqual([
      "hair_questions",
      "no_questions_left",
      "questions",
      "questions",
      "questions_to_answer",
    ]);
  });

  it("is only words from a number the questions were never sent to", async () => {
    await pressesAnswer();
    expect(sent).toEqual([]);
    expect(await chat()).toMatchObject([{ direction: "in", text: "Answer here", menu: null }]);
    expect(await chatState()).toBe("open");
  });

  it("is only words from the number a client has changed from", async () => {
    await asked();
    await env.DB.prepare("UPDATE people SET mobile_e164 = '+919810000009'").run();
    await pressesAnswer();
    expect(sent).toEqual([]);
  });

  it("is not what a client's own words are, the same among others", async () => {
    await asked();
    await arrives({ text: "I'll answer here tonight" });
    expect(await chat()).toMatchObject([{ direction: "in", menu: null }]);
    expect(await chatState()).toBe("open");
  });

  it("is answered once, however often it is reported, and not while messaging is off", async () => {
    await asked();
    const uuid = crypto.randomUUID();
    await arrives({ text: "Answer here", uuid });
    await arrives({ text: "Answer here", uuid });
    expect(sent).toHaveLength(1);
    await arrives({ text: "Answer here" }, formsOn(lock), false);
    expect(sent).toHaveLength(1);
  });

  it("is answered only so often a day", async () => {
    await asked();
    for (let presses = 0; presses < 32; presses += 1) await pressesAnswer();
    expect(sent).toHaveLength(30);
  });
});

describe("the questions' form", () => {
  const options = { form: "questions" } as const;
  const sends = (given: object = {}) => press(lock, { ...ANSWERS, ...given }, options);

  it("keeps the answers as the client's own version of their hair profile", async () => {
    expect(await sends()).toEqual(SENT);
    expect(await versionsOf(env.DB, PERSON)).toMatchObject([
      {
        recorded_by: { kind: "client" },
        fit: { norwood_stage: "V" },
        history: { remedies: ["minoxidil", "other"], skin_and_allergies: "Latex brings me out in a rash" },
      },
    ]);
  });

  it("keeps the first answers, a second press changing nothing", async () => {
    await Promise.all([sends(), sends()]);
    expect(await sends({ stage: "VII" })).toEqual(SENT);
    expect(await versionsOf(env.DB, PERSON)).toHaveLength(1);
  });

  it("takes a client not sure of their stage, with nothing to say of skin, at their word", async () => {
    expect(await sends({ stage: "not_sure", remedies: ["none"], skin: "" })).toEqual(SENT);
    expect(await latestProfile(env.DB, PERSON)).toMatchObject({
      fit: { norwood_stage: null },
      history: { remedies: ["none"], skin_and_allergies: null },
    });
  });

  it.each([
    ["sent empty", { stage: "", remedies: [], skin: "" }],
    ["sent as nothing", { stage: null, remedies: null, skin: null }],
    ["left out", { stage: undefined, remedies: undefined, skin: undefined }],
  ])("reads a question not shown, %s", async (_, unshown) => {
    await aHairProfile(PERSON, { norwood_stage: "IV", created_at: "2026-09-10T05:00:00.000Z" });
    expect(await sends({ ...unshown, remedies: ["none"] })).toEqual(SENT);
    expect(await latestProfile(env.DB, PERSON)).toMatchObject({
      fit: { norwood_stage: "IV" },
      history: { remedies: ["none"] },
    });
  });

  it("refuses None beside a remedy, and what it asked for left out, keeping nothing", async () => {
    const stays = (error: string) => ({ screen: "QUESTIONS", data: { ...ALL, error_message: error } });
    expect(await sends({ remedies: ["none", "other"] })).toEqual(
      stays("Choose None on its own, or the remedies you’ve tried."),
    );
    for (const left of [{ stage: "" }, { remedies: [] }])
      expect(await sends(left)).toEqual(stays("That didn’t go through. Try again."));
    expect(await versionsOf(env.DB, PERSON)).toEqual([]);
  });

  it.each([
    ["a stage it does not offer", { stage: "II" }],
    ["a remedy it does not offer", { remedies: ["onion juice"] }],
    ["more words than the box takes", { skin: "x".repeat(201) }],
    ["another form's press", { step: "look" }],
  ])("is over for %s", async (_, given) => {
    const token = await tokenFor(options);
    const data = { ...ANSWERS, ...given };
    expect((await says(lock, { action: "data_exchange", flow_token: token, data }, options)).status).toBe(427);
    expect(await versionsOf(env.DB, PERSON)).toEqual([]);
  });

  it("opens on the questions left, or on thanks where there are none", async () => {
    const opens = async () => (await says(lock, { action: "INIT", flow_token: await tokenFor(options) }, options)).said;
    expect(await opens()).toEqual({ screen: "QUESTIONS", data: ALL });
    await sends();
    expect(await opens()).toEqual(SENT);
  });

  it("keeps nothing for a number that is no client's, or no longer is", async () => {
    await env.DB.prepare("UPDATE people SET mobile_e164 = '+919810000009'").run();
    expect(await sends()).toEqual(SENT);
    expect((await env.DB.prepare("SELECT id FROM hair_profiles").all()).results).toEqual([]);
  });

  it("leaves no word of the answers in the logs, the audit log or what keeps a press from running twice", async () => {
    await sends();
    const kept = await Promise.all(
      ["audit_log", "idempotency", "chat_messages"].map((table) => env.DB.prepare(`SELECT * FROM ${table}`).all()),
    );
    for (const said of [logs.lines(), ...kept.map(({ results }) => results)].map((each) => JSON.stringify(each))) {
      expect(said).not.toContain("Latex");
      expect(said).not.toContain("minoxidil");
    }
  });
});
