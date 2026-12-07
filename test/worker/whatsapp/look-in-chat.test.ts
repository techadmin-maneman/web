// A look asked for inside WhatsApp, back in the same chat (src/domain/whatsapp/look-in-chat.ts;
// docs/decisions/0379-the-try-on-inside-whatsapp.md): the look with its buttons, or why there is none. NOW is Monday
// 21 September 2026, noon in India. Every name and number here is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { HINDI_APPROVED } from "../../../src/config/hindi-templates.ts";
import { PRESET_IDS } from "../../../src/config/presets.ts";
import type { Settings } from "../../../src/config/settings.ts";
import type { TemplateName } from "../../../src/config/message-templates.ts";
import { createLogger } from "../../../src/log.ts";
import type { ImageProvider, RenderFailure } from "../../../src/providers/image/index.ts";
import { verifyToken } from "../../../src/lib/signed-token.ts";
import type {
  ButtonsMessage,
  MessagingProvider,
  OutboundMessage,
  SendResult,
} from "../../../src/providers/messaging/index.ts";
import { sendMessage } from "../../../src/queues/messaging.ts";
import { advanceJob } from "../../../src/queues/render.ts";
import { sweep } from "../../../src/scheduled/sweeper.ts";
import { minutesAgo, OPTIONS as SWEEP, sweepEnv } from "../jobs/sweeper-fixtures.ts";
import {
  captureLogs,
  fakeDependencies,
  fakeQueue,
  LOCAL_CONFIG,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
} from "../helpers.ts";
import { insertJob, insertPerson, syntheticJpeg } from "../tryon-fixtures.ts";

const MOBILE = "+919810000001";
const MSG91: Settings["messaging"]["msg91"] = {
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: null,
};
const log = createLogger();

let logs: ReturnType<typeof captureLogs>;
/** What went to the number: messages with buttons, and templates. */
let inChat: ButtonsMessage[];
let templates: OutboundMessage[];
let answer: SendResult;

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  inChat = [];
  templates = [];
  answer = { ok: true, providerMessageId: "wa-chat" };
  await insertPerson("p", MOBILE, "Arjun Mehta");
});

const provider: MessagingProvider = {
  send: (message) => {
    templates.push(message);
    return Promise.resolve({ ok: true, providerMessageId: "wa-template" });
  },
  connection: () => Promise.resolve({ open: true }),
  buttons: (to, message) => {
    expect(to).toBe(MOBILE);
    inChat.push(message);
    return Promise.resolve(answer);
  },
};

/** Their chat, and when they last wrote in it. */
async function wrote(at: string = minutesAgo(5), language: "en" | "hi" = "en", author = "client"): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO conversations (id, mobile_e164, opened_at, last_message_at, created_at, updated_at, language)
       VALUES ('chat', ?1, ?2, ?2, ?2, ?2, ?3)`,
    ).bind(MOBILE, at, language),
    env.DB.prepare(
      `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
       VALUES (?1, 'chat', 'in', ?2, 'See your new look', ?3, ?3)`,
    ).bind(crypto.randomUUID(), author, at),
  ]);
}

/** A look asked for in the form, unless it says from the site. */
const asked = (job: Parameters<typeof insertJob>[0] | object = {}) =>
  insertJob({ id: "job", person_id: "p", preset: "quiff", whatsapp_language: "en", ...job });

const filed = async () =>
  (await env.DB.prepare("SELECT text, menu, delivery FROM chat_messages WHERE direction = 'out'").all()).results;

describe("the look, made", () => {
  const ready = (job: object = {}) => asked({ state: "ready", result_key: "results/job.png", ...job });

  /** The look's message sent, through MSG91 unless it says. */
  async function goes(messaging: MessagingProvider = provider, msg91 = MSG91) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO outbound_messages (id, created_at, person_id, kind, subject_id, state, queued_at)
       VALUES ('m', ?1, 'p', 'tryon_result', 'job', 'queued', ?1)`,
    )
      .bind(NOW.toISOString())
      .run();
    const settings = { ...LOCAL_SETTINGS, messaging: { ...LOCAL_SETTINGS.messaging, msg91 } };
    const config = { ...LOCAL_CONFIG, settings };
    const next = await sendMessage({
      db: env.DB,
      config,
      deps: fakeDependencies({ messaging }),
      log,
      messageId: "m",
    });
    const message = await env.DB.prepare("SELECT state, provider_message_id FROM outbound_messages").first();
    return { next, message };
  }

  it("comes in the chat, named, with Book and Talk to us beneath it", async () => {
    await wrote();
    await ready();
    expect((await goes()).message).toEqual({ state: "sent", provider_message_id: "wa-chat" });
    expect(templates).toEqual([]);
    expect(inChat).toEqual([
      {
        text: "Here’s your new look: Quiff.\nAn illustration, not a photo of a result.",
        picture: expect.any(String) as string,
        buttons: {
          kind: "replies",
          replies: [
            { id: "menu_book", title: "Book consultation" },
            { id: "menu_talk", title: "Talk to us" },
          ],
        },
      },
    ]);
    const link = new URL(inChat[0]?.picture ?? "");
    const token = link.pathname.replace("/api/result/", "");
    expect(await verifyToken(LOCAL_SETTINGS.tryon.linkSigningKey, "result", token, NOW)).toBe("results/job.png");
  });

  it("comes in the form's language", async () => {
    await wrote();
    await ready({ whatsapp_language: "hi" });
    await goes();
    expect(inChat).toMatchObject([
      {
        text: "यह रहा आपका नया लुक: क्विफ़।\nयह एक चित्रण है, नतीजे की फ़ोटो नहीं।",
        buttons: { replies: [{ title: "कंसल्टेशन बुक करें" }, { title: "हमसे बात करें" }] },
      },
    ]);
  });

  it.each(PRESET_IDS.map((preset) => [preset]))("has a name for %s", async (preset) => {
    await wrote();
    await ready({ preset });
    await goes();
    expect(inChat[0]?.text).toMatch(/^Here’s your new look: [A-Z][a-z]+( [a-z]+)?\.\n/);
  });

  it.each([
    ["one asked for on the site", {}, { whatsapp_language: null }],
    ["someone who last wrote more than a day ago", { at: minutesAgo(24 * 60 + 1) }, {}],
    ["someone who wrote in the app alone", { author: "app" }, {}],
  ])("goes as a template to %s", async (_who, { at, author }: { at?: string; author?: string }, job) => {
    await wrote(at, "en", author);
    await ready(job);
    expect((await goes()).message).toEqual({ state: "sent", provider_message_id: "wa-template" });
    expect(inChat).toEqual([]);
    expect(templates).toMatchObject([{ template: "tryon_result_v1", language: "en", media: { type: "image/png" } }]);
  });

  it("goes as a template to someone with no chat of theirs", async () => {
    await ready();
    await goes();
    expect([inChat.length, templates.length]).toEqual([0, 1]);
  });

  it("goes as a template in Hindi to someone who chose it", async () => {
    const approved = HINDI_APPROVED as Set<TemplateName>;
    approved.add("tryon_result_v1");
    onTestFinished(() => {
      approved.delete("tryon_result_v1");
    });
    await wrote(minutesAgo(25 * 60), "hi");
    await ready({ whatsapp_language: "hi" });
    await goes();
    expect(templates).toMatchObject([
      { template: "tryon_result_v1", language: "hi", params: ["Arjun", expect.any(String)] },
    ]);
  });

  it("goes as a template where WhatsApp refuses the one with buttons", async () => {
    answer = { ok: false, transient: false, detail: "no such message" };
    await wrote();
    await ready();
    expect((await goes()).message).toEqual({ state: "sent", provider_message_id: "wa-template" });
    expect([inChat.length, templates.length]).toEqual([1, 1]);
  });

  it("is sent no other way where MSG91 does not answer in time, as it may have gone", async () => {
    answer = { ok: false, transient: false, unconfirmed: true, detail: "no reply in time" };
    await wrote();
    await ready();
    expect((await goes()).message).toEqual({ state: "failed", provider_message_id: null });
    expect([inChat.length, templates.length]).toEqual([1, 0]);
  });

  it("goes as a template through a provider that sends no buttons", async () => {
    await wrote();
    await ready();
    await goes({ send: (message) => provider.send(message), connection: () => provider.connection() });
    expect(templates).toHaveLength(1);
  });

  it.each([
    ["MSG91 is down", { ok: false, transient: true, detail: "HTTP 503" }, "queued"],
    ["our key is refused", { ok: false, transient: false, bridgeDown: true, detail: "key refused" }, "queued"],
  ] as const)("is sent again later, in the chat, where %s", async (_why, refused, state) => {
    answer = refused;
    await wrote();
    await ready();
    expect((await goes()).message).toMatchObject({ state });
    expect(templates).toEqual([]);
    answer = { ok: true, providerMessageId: "wa-chat" };
    expect((await goes()).message).toEqual({ state: "sent", provider_message_id: "wa-chat" });
    expect([inChat.length, templates.length]).toEqual([2, 0]);
  });
});

describe("a look that was not made", () => {
  const ANOTHER = [{ id: "menu_look", title: "Try another photo" }];
  const AGAIN_OR_BOOK = [
    { id: "menu_look", title: "See your new look" },
    { id: "menu_book", title: "Book consultation" },
  ];
  const BOOK = [{ id: "menu_book", title: "Book consultation" }];

  /** The render fails, as YouCam says. */
  async function fails(
    failure: Pick<RenderFailure, "code"> & Partial<RenderFailure>,
    settings: Settings = LOCAL_SETTINGS,
  ): Promise<void> {
    await env.UPLOADS.put("uploads/job", syntheticJpeg(800, 800));
    const image: ImageProvider = {
      ...fakeDependencies().image,
      submit: () => Promise.resolve({ ok: false, failure: { transient: false, alert: false, detail: "", ...failure } }),
    };
    const deps = fakeDependencies({ messaging: provider, image });
    const renderEnv = { DB: env.DB, UPLOADS: env.UPLOADS, RESULTS: env.RESULTS, MESSAGE_QUEUE: fakeQueue() };
    await advanceJob({
      env: renderEnv,
      deps,
      log,
      jobId: "job",
      options: { resultRetentionDays: 30, settings },
    });
    expect(await env.DB.prepare("SELECT state FROM tryon_jobs").first()).toEqual({ state: "failed" });
  }
  const queued = (job: object = {}) => asked({ state: "queued", uploaded_at: NOW.toISOString(), ...job });

  it.each([
    ["no_face", "We couldn’t see your face clearly.\nTry a well-lit photo, taken straight on.", ANOTHER],
    ["no_shoulders", "We need to see your shoulders.\nUse a photo that shows your head and shoulders.", ANOTHER],
    ["face_angle", "Face the camera straight on.\nThen take the photo again.", ANOTHER],
    ["several_people", "Only you in the photo, please.\nUse a photo with no one else in it.", ANOTHER],
    ["not_styleable", "We couldn’t style this photo.\nPlease try another one.", ANOTHER],
    ["refused", "Please try another photo.\nWe can’t use this one.", ANOTHER],
    ["unavailable", "Try-on is temporarily unavailable.\nBook a free consultation and see the real thing.", BOOK],
    [
      undefined,
      "The look didn’t work this time.\nWe couldn’t make your look this time. Try again, or book a free consultation to see it in person.",
      AGAIN_OR_BOOK,
    ],
  ] as const)("says why, and what to do: %s", async (reason, text, replies) => {
    await wrote();
    await queued();
    await fails({ code: "render_failed", ...(reason === undefined ? {} : { reason }) });
    expect(inChat).toEqual([{ text, buttons: { kind: "replies", replies } }]);
    expect(await filed()).toEqual([{ text, menu: "look", delivery: "sent" }]);
  });

  it.each([
    ["no_face", "We couldn’t see your face clearly."],
    ["refused", "We can’t use this photo."],
    [undefined, "The look didn’t work this time."],
  ] as const)("offers no other try to a number out of them for the day: %s", async (reason, why) => {
    await wrote();
    await queued();
    const spent = { ...LOCAL_SETTINGS, tryon: { ...LOCAL_SETTINGS.tryon, claimMobileDailyLimit: 0 } };
    await fails({ code: "render_failed", ...(reason === undefined ? {} : { reason }) }, spent);
    const text = `${why}\nThis number is out of tries for today. Try again tomorrow.`;
    const replies = [...BOOK, { id: "menu_talk", title: "Talk to us" }];
    expect(inChat).toEqual([{ text, buttons: { kind: "replies", replies } }]);
  });

  it("offers no other try in Hindi either", async () => {
    await wrote();
    await queued({ whatsapp_language: "hi" });
    const spent = { ...LOCAL_SETTINGS, tryon: { ...LOCAL_SETTINGS.tryon, claimMobileDailyLimit: 0 } };
    await fails({ code: "render_failed", reason: "refused" }, spent);
    const text = "यह फ़ोटो काम नहीं आएगी।\nइस नंबर से आज की कोशिशें पूरी हो चुकी हैं। कल फिर कोशिश करें।";
    const replies = [
      { id: "menu_book", title: "कंसल्टेशन बुक करें" },
      { id: "menu_talk", title: "हमसे बात करें" },
    ];
    expect(inChat).toEqual([{ text, buttons: { kind: "replies", replies } }]);
  });

  it("says a photograph we cannot read is one", async () => {
    await wrote();
    await queued();
    await fails({ code: "photo_unreadable" });
    expect(inChat).toMatchObject([
      { text: expect.stringMatching(/^We can’t use this photo\.\n/) as string, buttons: { replies: ANOTHER } },
    ]);
  });

  it("says so in the form's language", async () => {
    await wrote();
    await queued({ whatsapp_language: "hi" });
    await fails({ code: "render_failed", reason: "no_face" });
    expect(inChat).toMatchObject([
      {
        text: "आपका चेहरा साफ़ नहीं दिखा।\nअच्छी रोशनी में, सामने से फ़ोटो लें।",
        buttons: { replies: [{ id: "menu_look", title: "दूसरी फ़ोटो चुनें" }] },
      },
    ]);
  });

  it("is kept in the chat as not sent, where WhatsApp refuses it", async () => {
    answer = { ok: false, transient: false, detail: "refused" };
    await wrote();
    await queued();
    await fails({ code: "render_failed" });
    expect(await filed()).toMatchObject([{ delivery: "failed" }]);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "look_failure_untold", job_id: "job" }));
  });

  it("is told on the site alone, where it was asked for there", async () => {
    await wrote();
    await queued({ whatsapp_language: null });
    await fails({ code: "render_failed", reason: "no_face" });
    expect(inChat).toEqual([]);
  });

  it("is told to no one with messages off, erased, or with no chat", async () => {
    await queued();
    await fails({ code: "render_failed" });
    await wrote();
    const off = { ...LOCAL_SETTINGS, messaging: { ...LOCAL_SETTINGS.messaging, enabled: false } };
    for (const [change, settings] of [
      ["UPDATE people SET erased_at = NULL", off],
      ["UPDATE people SET erased_at = '2026-09-21T00:00:00.000Z'", LOCAL_SETTINGS],
    ] as const) {
      await env.DB.prepare(change).run();
      await env.DB.prepare("UPDATE tryon_jobs SET state = 'queued', submit_started_at = NULL").run();
      await fails({ code: "render_failed" }, settings);
    }
    expect(inChat).toEqual([]);
  });

  it("is told where its render died unseen, once", async () => {
    await wrote();
    await queued({ created_at: minutesAgo(20), submit_started_at: minutesAgo(15) });
    const deps = fakeDependencies({ messaging: provider });
    for (let sweeps = 0; sweeps < 2; sweeps += 1) await sweep(sweepEnv().bindings, deps, log, SWEEP);
    expect(inChat).toMatchObject([{ buttons: { replies: AGAIN_OR_BOOK } }]);
  });

  it("is told where its result was lost, once", async () => {
    await wrote();
    await asked({
      state: "downloading",
      provider_task_id: "t",
      provider_result_url: "https://cdn.test/r.png",
      provider_result_expires_at: minutesAgo(1),
    });
    const deps = fakeDependencies({ messaging: provider });
    for (let sweeps = 0; sweeps < 2; sweeps += 1) await sweep(sweepEnv().bindings, deps, log, SWEEP);
    expect(inChat).toHaveLength(1);
  });
});
