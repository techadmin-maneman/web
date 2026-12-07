// The try-on inside WhatsApp (src/domain/whatsapp/look-form.ts; docs/decisions/0379-the-try-on-inside-whatsapp.md): each
// button of the form, from the photograph to the look on its way. NOW is Monday 21 September 2026, noon in India. Every
// name and number here is made up, and the photographs are no pictures of anyone.

import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PresetId } from "../../../src/config/presets.ts";
import type { FormPhotos } from "../../../src/providers/form-photos.ts";
import { captureLogs, fakeDependencies, fakeQueue, LOCAL_SETTINGS, markDatabase, NOW } from "../helpers.ts";
import { insertJob, insertPerson, syntheticJpeg } from "../tryon-fixtures.ts";
import {
  formsOn,
  MOBILE,
  newLock,
  photoSent,
  press,
  says,
  tokenFor,
  type FormOptions,
  type Lock,
} from "./form-fixtures.ts";

let lock: Lock;
let logs: ReturnType<typeof captureLogs>;
/** The photograph they choose, and the same as WhatsApp sends it. */
const PHOTO = syntheticJpeg(768, 1024, "theirs");
let photo: Awaited<ReturnType<typeof photoSent>>;
let queues: { RENDER_QUEUE: ReturnType<typeof fakeQueue>; CRM_QUEUE: ReturnType<typeof fakeQueue> };

beforeAll(async () => {
  lock = await newLock();
  photo = await photoSent(PHOTO);
});

beforeEach(async () => {
  logs = captureLogs();
  await markDatabase();
  queues = { RENDER_QUEUE: fakeQueue(), CRM_QUEUE: fakeQueue() };
});

const NAME = "Karan Bhatia";
const WAY = { screen: "WAY", data: {} };
const HAD = { sent: "Your look has already been sent. One look every 30 days.", way: "Your new look is on its way." };
const AGAIN = "That didn’t go through. Try again.";
const UNUSABLE = "We can’t use this photo. Go back and choose another.";
const BUSY = "The try-on is busy just now. Try again in a few minutes, or book a consultation and see it in person.";
const TOO_MANY = "This number is out of tries for today. Try again tomorrow.";

/** WhatsApp's servers, which hold the photograph, and Cloudflare Images. */
const photosThat = (does: Partial<FormPhotos> = {}): FormPhotos => ({
  fetch: (url) => Promise.resolve(url === photo.sent.cdn_url ? photo.file : null),
  jpeg: (bytes) => Promise.resolve(bytes),
  ...does,
});

const opened = (options: FormOptions = {}, does: Partial<FormPhotos> = {}): FormOptions => ({
  form: "look",
  ...options,
  deps: { formPhotos: photosThat(does), ...options.deps },
  bindings: { ...queues, ...options.bindings },
});
/** Continue, pressed under the photograph. */
const chooses = (name: object = {}, options: FormOptions = {}) =>
  press(lock, { step: "photo", name: NAME, typed: "", ...name }, opened(options));
/** Send my look, pressed. */
const sends = (given: object = {}, options: FormOptions = {}, does: Partial<FormPhotos> = {}) =>
  press(lock, { step: "look", name: NAME, look: "quiff", photo: [photo.sent], ...given }, opened(options, does));

const rows = async (sql: string) => (await env.DB.prepare(sql).all()).results;
const jobs = () => rows("SELECT state, preset FROM tryon_jobs ORDER BY state");
const NOTHING = ["people", "consents", "leads", "outbound_messages", "tryon_jobs", "touches"];
const expectNothingKept = async () => {
  for (const table of NOTHING) expect(await rows(`SELECT 1 FROM ${table}`)).toEqual([]);
  expect((await env.UPLOADS.list()).objects).toEqual([]);
  expect(queues.RENDER_QUEUE.sent).toEqual([]);
};
const stays = (error: string) => ({ screen: "LOOKS", data: { name: NAME, error_message: error } });

/** A look this number asked for on an earlier day. */
async function hadLook(state: string, daysAgo = 3, preset: PresetId | null = "quiff"): Promise<void> {
  await insertPerson("p1", MOBILE);
  const claimed = new Date(NOW.getTime() - daysAgo * 24 * 60 * 60_000).toISOString();
  await insertJob({ id: crypto.randomUUID(), person_id: "p1", state, claimed_at: claimed, preset });
}
const stopped = () =>
  env.DB.prepare(
    `INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at)
     VALUES ('a1', 'tryon_paused:credits', 'YouCam is out of units', 1, ?1, ?1)`,
  )
    .bind(NOW.toISOString())
    .run();
const tryonLimit = (limit: Partial<typeof LOCAL_SETTINGS.tryon>): FormOptions => ({
  settings: {
    tryon: { ...LOCAL_SETTINGS.tryon, ...limit },
    messaging: { ...LOCAL_SETTINGS.messaging, msg91: formsOn(lock) },
  },
});

describe("the form's photograph", () => {
  it("goes on to the looks with their WhatsApp name, and writes nothing", async () => {
    expect(await chooses()).toEqual({ screen: "LOOKS", data: { name: NAME } });
    await expectNothingKept();
  });

  it("takes the name they type where WhatsApp's is none", async () => {
    for (const name of ["", "~*King*~ 007"]) {
      expect(await chooses({ name, typed: " Karan Bhatia " })).toEqual({ screen: "LOOKS", data: { name: NAME } });
    }
  });

  it.each([
    ["en", "", "Enter your name."],
    ["en", "Karan 007", "Use letters only in your name."],
    ["hi", "", "अपना नाम लिखें।"],
    ["hi", "Karan 007", "नाम में सिर्फ़ अक्षर लिखें।"],
  ] as const)("asks for a name again (%s, %j)", async (language, typed, error) => {
    expect(await chooses({ name: "", typed }, { language })).toEqual({
      screen: "PHOTO",
      data: { name: "", ask_name: true, error_message: error },
    });
  });

  it.each([
    ["ready", HAD.sent],
    ["expired", HAD.sent],
    ["queued", HAD.way],
    ["rendering", HAD.way],
    ["downloading", HAD.way],
  ])("says where their look stands, one that is %s", async (state, error) => {
    await hadLook(state);
    expect(await chooses()).toEqual({ screen: "PHOTO", data: { name: NAME, ask_name: false, error_message: error } });
  });

  it("says so in Hindi to someone who chose it", async () => {
    await hadLook("ready");
    expect((await chooses({}, { language: "hi" })).data.error_message).toBe(
      "आपका लुक भेजा जा चुका है। 30 दिन में एक ही लुक मिलता है।",
    );
  });

  it.each([
    ["one that failed", "failed", 3, "quiff"],
    ["one not yet asked for", "awaiting_upload", 0, null],
    ["one never asked for", "expired", 3, null],
    ["one from before the last 30 days", "ready", 31, "quiff"],
  ] as const)("lets a number on after %s", async (_look, state, daysAgo, preset) => {
    await hadLook(state, daysAgo, preset);
    expect((await chooses()).screen).toBe("LOOKS");
    expect(await sends()).toEqual(WAY);
  });

  it.each([
    ["looks", { claimMobileDailyLimit: 0 }],
    ["messages", { resultMessageMobileDailyLimit: 0 }],
  ])("says where the number is out of %s for the day", async (_what, limit) => {
    expect((await chooses({}, tryonLimit(limit))).data.error_message).toBe(TOO_MANY);
  });

  it("says one look a day where that is what ops set", async () => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('tryon_look_days', '1', 'ops', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    await hadLook("ready", 0);
    const said = async (language: "en" | "hi") => (await chooses({}, { language })).data.error_message;
    expect(await said("en")).toBe("Your look has already been sent. One look a day.");
    expect(await said("hi")).toBe("आपका लुक भेजा जा चुका है। दिन में एक ही लुक मिलता है।");
  });

  it("counts the days between looks that ops set", async () => {
    await env.DB.prepare(
      "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('tryon_look_days', '2', 'ops', ?1)",
    )
      .bind(NOW.toISOString())
      .run();
    await hadLook("ready", 3);
    expect((await chooses()).screen).toBe("LOOKS");
  });

  it("says the try-on is stopped", async () => {
    await stopped();
    const error = "Try-on is temporarily unavailable. Book a free consultation and see the real thing.";
    expect((await chooses()).data.error_message).toBe(error);
    expect((await chooses({}, { language: "hi" })).data.error_message).toBe(
      "ट्राई-ऑन अभी बंद है। मुफ़्त कंसल्टेशन बुक करें और असली लुक देखें।",
    );
  });
});

describe("Send my look", () => {
  it("puts the look on its way: their photograph, the look they chose, and the chat's language", async () => {
    expect(await sends()).toEqual(WAY);

    const [job] = await rows("SELECT * FROM tryon_jobs");
    expect(job).toMatchObject({
      state: "queued",
      preset: "quiff",
      whatsapp_language: "en",
      photo_consent_version: "photo-v8",
      gate_notice: "whatsapp-look-v1",
      number_proved_at: NOW.toISOString(),
      claimed_at: NOW.toISOString(),
      uploaded_at: NOW.toISOString(),
      ip_hash: "",
      ga_client_id: null,
    });
    const id = String(job?.id);
    const kept = await env.UPLOADS.get(`uploads/${id}`);
    expect(new Uint8Array((await kept?.arrayBuffer()) ?? new ArrayBuffer(0))).toEqual(PHOTO);
    expect(queues.RENDER_QUEUE.sent).toEqual([{ job_id: id, request_id: expect.any(String) as string }]);
    expect(await rows("SELECT kind, state, subject_id FROM outbound_messages")).toEqual([
      { kind: "tryon_result", state: "waiting", subject_id: id },
    ]);
  });

  it("is a try-on lead from WhatsApp, of someone who agreed to the look alone", async () => {
    await sends();
    expect(await rows("SELECT mobile_e164, name, contactable FROM people")).toEqual([
      { mobile_e164: MOBILE, name: NAME, contactable: 0 },
    ]);
    expect(
      await rows("SELECT purpose, granted, notice_version, source, ip_hash FROM consents ORDER BY purpose"),
    ).toEqual([
      {
        purpose: "result_delivery",
        granted: 1,
        notice_version: "whatsapp-look-v1",
        source: "whatsapp_try_on",
        ip_hash: null,
      },
      { purpose: "tryon_photo", granted: 1, notice_version: "photo-v8", source: "whatsapp_try_on", ip_hash: null },
    ]);
    const [lead] = await rows("SELECT id, source, landing_path FROM leads");
    expect(lead).toMatchObject({ source: "tryon", landing_path: null });
    expect(queues.CRM_QUEUE.sent).toEqual([{ lead_id: lead?.id, request_id: expect.any(String) as string }]);
    expect(await rows("SELECT via, visitor_id, user_agent, client_ip FROM touches")).toEqual([
      { via: "whatsapp", visitor_id: null, user_agent: null, client_ip: null },
    ]);
  });

  it("agrees to the notices in Hindi, in Hindi", async () => {
    expect(await sends({}, { language: "hi" })).toEqual(WAY);
    expect(await rows("SELECT notice_version FROM consents ORDER BY purpose")).toEqual([
      { notice_version: "whatsapp-look-hi-v1" },
      { notice_version: "whatsapp-photo-hi-v1" },
    ]);
    expect(await rows("SELECT whatsapp_language FROM tryon_jobs")).toEqual([{ whatsapp_language: "hi" }]);
  });

  it("keeps a person's own name, where we hold one", async () => {
    await insertPerson("p1", MOBILE, "Karan B");
    await sends();
    expect(await rows("SELECT id, name FROM people")).toEqual([{ id: "p1", name: "Karan B" }]);
  });

  it("makes the photograph the size the try-on takes, then a smaller copy to keep", async () => {
    const sizes: object[] = [];
    const jpeg: FormPhotos["jpeg"] = (_bytes, size) => {
      sizes.push(size);
      return Promise.resolve(syntheticJpeg(768, 1024, sizes.length === 1 ? "photo" : "copy"));
    };
    await sends({}, {}, { jpeg });
    expect(sizes).toEqual([
      { longSide: 1024, quality: 90 },
      { longSide: 1024, quality: 75 },
    ]);
    const [job] = await rows("SELECT id, copy_key FROM tryon_jobs");
    expect(job?.copy_key).toBe(`tryons/${String(job?.id)}/before.jpg`);
    const copy = await env.CLIENT_PHOTOS.get(String(job?.copy_key));
    expect(await copy?.text()).toContain("copy");
  });

  it.each([
    [
      "Images makes none",
      {},
      { jpeg: (bytes: Uint8Array, { quality }: { quality: number }) => Promise.resolve(quality === 75 ? null : bytes) },
    ],
    ["it cannot be stored", { CLIENT_PHOTOS: { put: () => Promise.reject(new Error("R2 is down")) } }, {}],
  ])("does without the copy where %s", async (_why, bindings, does) => {
    expect(await sends({}, { bindings }, does)).toEqual(WAY);
    expect(await rows("SELECT state, copy_key FROM tryon_jobs")).toEqual([{ state: "queued", copy_key: null }]);
  });

  it("answers the same press again as it was answered, and makes one look", async () => {
    expect(await sends()).toEqual(WAY);
    expect(await sends()).toEqual(WAY);
    expect(await jobs()).toEqual([{ state: "queued", preset: "quiff" }]);
    expect(queues.RENDER_QUEUE.sent).toHaveLength(1);
  });

  it("makes it again where the same press comes once it has failed", async () => {
    await sends();
    await env.DB.prepare("UPDATE tryon_jobs SET state = 'failed'").run();
    expect(await sends()).toEqual(WAY);
    expect((await jobs()).map(({ state }) => state)).toEqual(["failed", "queued"]);
    expect(queues.RENDER_QUEUE.sent).toHaveLength(2);
  });

  it("says it has been sent where the same press comes after that", async () => {
    await sends();
    await env.DB.prepare("UPDATE tryon_jobs SET state = 'ready'").run();
    expect(await sends()).toEqual(stays(HAD.sent));
    expect(queues.RENDER_QUEUE.sent).toHaveLength(1);
  });

  it("makes one look of two pressed one after the other", async () => {
    await sends();
    expect(await sends({ look: "side-part" })).toEqual(stays(HAD.way));
    expect(await jobs()).toEqual([{ state: "queued", preset: "quiff" }]);
  });

  it("is on its way where the same look is asked for again, its photograph sent afresh", async () => {
    await sends();
    expect(await sends({ photo: [{ ...photo.sent, file_name: "again.jpg" }] })).toEqual(WAY);
    expect(await jobs()).toEqual([{ state: "queued", preset: "quiff" }]);
  });

  it("makes one look of two pressed at once", async () => {
    const answers = await Promise.all([sends(), sends({ look: "side-part" })]);
    expect(answers).toHaveLength(2);
    expect(answers).toEqual(expect.arrayContaining([WAY, stays(HAD.way)]));
    expect(await rows("SELECT 1 FROM tryon_jobs WHERE state = 'queued'")).toHaveLength(1);
    expect(queues.RENDER_QUEUE.sent).toHaveLength(1);
  });

  it("says where there is no more to send: the look went since the photograph was chosen", async () => {
    await hadLook("ready");
    expect(await sends()).toEqual(stays(HAD.sent));
    expect(queues.RENDER_QUEUE.sent).toEqual([]);
  });

  it("says where the try-on stopped since", async () => {
    await stopped();
    expect(await sends()).toEqual(
      stays("Try-on is temporarily unavailable. Book a free consultation and see the real thing."),
    );
    await expectNothingKept();
  });

  it("says where the number is out of tries for the day", async () => {
    const full = tryonLimit({ renderDailyCeiling: 0 });
    for (let tries = 0; tries < 3; tries += 1) expect(await sends({}, full)).toEqual(stays(BUSY));
    expect(await sends()).toEqual(stays(TOO_MANY));
    expect(await sends({}, { mobile: "+919810000003" })).toEqual(WAY);
  });

  it("takes no try for a photograph that does not reach us, up to ten in a day", async () => {
    const unfetched = { fetch: () => Promise.resolve(null) };
    for (let photos = 0; photos < 9; photos += 1) expect(await sends({}, {}, unfetched)).toEqual(stays(AGAIN));
    await expectNothingKept();
    expect(await sends()).toEqual(WAY);
    await env.DB.prepare("UPDATE tryon_jobs SET state = 'failed'").run();
    expect(await sends({ look: "side-part" })).toEqual(stays(TOO_MANY));
    expect((await chooses()).data.error_message).toBe(TOO_MANY);
  });

  it("says so where it has had its messages for the day", async () => {
    expect(await sends({}, tryonLimit({ resultMessageMobileDailyLimit: 0 }))).toEqual(stays(TOO_MANY));
    await expectNothingKept();
  });

  it("is busy past the day's uploads, and tells us once", async () => {
    const deps = fakeDependencies();
    const full = { ...tryonLimit({ uploadDailyCeiling: 0 }), deps: { alert: deps.alert, alertOnce: deps.alertOnce } };
    expect(await sends({}, full)).toEqual(stays(BUSY));
    await expectNothingKept();
    expect(deps.alerts).toEqual([expect.stringContaining("upload ceiling (0)") as string]);
  });

  it("spends none of the day's uploads on a photograph it cannot use, nor a try on a day with none left", async () => {
    const one = tryonLimit({ uploadDailyCeiling: 1 });
    expect(await sends({}, one, { fetch: () => Promise.resolve(null) })).toEqual(stays(AGAIN));
    expect(await sends({}, one, { jpeg: () => Promise.resolve(syntheticJpeg(90, 120)) })).toEqual(stays(UNUSABLE));
    expect(await sends({}, one)).toEqual(WAY);

    const other: FormOptions = { mobile: "+919810000003" };
    for (let presses = 0; presses < 3; presses += 1) expect(await sends({}, { ...one, ...other })).toEqual(stays(BUSY));
    expect(await sends({}, other)).toEqual(WAY);
  });

  it("fetches no photograph once the day's uploads are spent, and counts none against the number", async () => {
    const full = tryonLimit({ uploadDailyCeiling: 0 });
    let fetched = 0;
    const fetch = () => Promise.resolve(((fetched += 1), null));
    for (let presses = 0; presses < 11; presses += 1) expect(await sends({}, full, { fetch })).toEqual(stays(BUSY));
    expect(fetched).toBe(0);
    expect(await sends()).toEqual(WAY);
  });

  it("is busy past the day's renders, and lets the number try again", async () => {
    expect(await sends({}, tryonLimit({ renderDailyCeiling: 0 }))).toEqual(stays(BUSY));
    expect(await rows("SELECT state, failure_code FROM tryon_jobs")).toEqual([
      { state: "failed", failure_code: "busy" },
    ]);
    expect(queues.RENDER_QUEUE.sent).toEqual([]);
    expect(await sends()).toEqual(WAY);
  });

  it("lets them press again where the photograph could not be stored", async () => {
    const bindings = { UPLOADS: { put: () => Promise.reject(new Error("R2 is down")) } };
    await expect(sends({}, { bindings })).rejects.toThrow();
    expect(await rows("SELECT state, uploaded_at FROM tryon_jobs")).toEqual([
      { state: "awaiting_upload", uploaded_at: null },
    ]);
    expect(await rows("SELECT 1 FROM people")).toEqual([]);
    expect(await sends()).toEqual(WAY);
  });
});

describe("a photograph that cannot be used", () => {
  it("is asked for again where it does not come from WhatsApp's servers", async () => {
    expect(await sends({}, {}, { fetch: () => Promise.resolve(null) })).toEqual(stays(AGAIN));
    await expectNothingKept();
    expect(await sends()).toEqual(WAY);
  });

  it("is asked for again where the file is not the one its lock is for", async () => {
    const changed = photo.file.map((byte, at) => (at === 3 ? byte ^ 1 : byte));
    expect(await sends({}, {}, { fetch: () => Promise.resolve(changed) })).toEqual(stays(AGAIN));
    await expectNothingKept();
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ event: "whatsapp_photo_unopened", bytes: changed.byteLength }),
    );
  });

  it("is asked for again where Images cannot be reached", async () => {
    expect(await sends({}, {}, { jpeg: () => Promise.resolve(null) })).toEqual(stays(AGAIN));
    await expectNothingKept();
  });

  it("tells us once Images has failed on three in a row, until it reads one", async () => {
    const { alerts, alertOnce, resolveAlert } = fakeDependencies();
    const deps = { alertOnce, resolveAlert };
    const fails = () => sends({}, { deps }, { jpeg: () => Promise.resolve(null) });
    for (let photos = 0; photos < 2; photos += 1) await fails();
    expect(alerts).toEqual([]);
    for (let photos = 0; photos < 2; photos += 1) await fails();
    expect(alerts).toEqual([expect.stringMatching(/^Check Cloudflare Images .* the last 3 photos/) as string]);

    expect(await sends({}, { deps })).toEqual(WAY);
    expect(await rows("SELECT key, resolved_at FROM alerts")).toEqual([
      { key: "look_photos_failing", resolved_at: NOW.toISOString() },
    ]);
  });

  it("does not take a file that is no picture for Images failing", async () => {
    const other = await photoSent(new TextEncoder().encode("not a picture"));
    const does = { fetch: () => Promise.resolve(other.file), jpeg: () => Promise.resolve(null) };
    await sends({ photo: [other.sent] }, {}, does);
    expect(await rows("SELECT 1 FROM alerts")).toEqual([]);
  });

  it.each([
    ["en", UNUSABLE],
    ["hi", "यह फ़ोटो काम नहीं आएगी। पीछे जाकर दूसरी चुनें।"],
  ] as const)("is said to be no picture, where it is none (%s)", async (language, error) => {
    const other = await photoSent(new TextEncoder().encode("not a picture"));
    const does = { fetch: () => Promise.resolve(other.file), jpeg: () => Promise.resolve(null) };
    expect((await sends({ photo: [other.sent] }, { language }, does)).data.error_message).toBe(error);
    await expectNothingKept();
  });

  it("is said to be of no use where it is too small", async () => {
    const small = { jpeg: () => Promise.resolve(syntheticJpeg(90, 120)) };
    expect(await sends({}, {}, small)).toEqual(stays(UNUSABLE));
    await expectNothingKept();
  });
});

describe("a press the form does not send", () => {
  it.each([
    ["a look we do not offer", () => ({ look: "mullet" as PresetId })],
    ["no photograph", () => ({ photo: [] })],
    ["two photographs", () => ({ photo: [photo.sent, photo.sent] })],
    ["a photograph with nothing to open it", () => ({ photo: [{ cdn_url: photo.sent.cdn_url }] })],
    ["the booking form's step", () => ({ step: "area", pincode: "122018" })],
    ["no step", () => ({ step: undefined })],
  ])("is over: %s", async (_press, given) => {
    await expect(sends(given())).rejects.toThrow("427");
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "whatsapp_form_unread", form: "look" }));
    await expectNothingKept();
  });

  it("is over: the look's, in the booking form", async () => {
    const data = { step: "look", name: NAME, look: "quiff", photo: [photo.sent] };
    const options = opened({ form: "book" });
    const said = { action: "data_exchange", flow_token: await tokenFor(options), data };
    expect((await says(lock, said, options)).status).toBe(427);
    await expectNothingKept();
  });

  it("is asked again: a look for no name", async () => {
    expect((await sends({ name: "" })).data.error_message).toBe(AGAIN);
    await expectNothingKept();
  });
});

it("keeps the number, the name, and the photograph's link and keys out of the log", async () => {
  await sends();
  await sends(
    { look: "side-part" },
    { mobile: "+919810000003" },
    { fetch: () => Promise.resolve(photo.file.slice(1)) },
  );
  expect(logs.lines()).toContainEqual(
    expect.objectContaining({ event: "whatsapp_form_answered", form: "look", screen: "WAY", error: false }),
  );
  const { encryption_key: key, hmac_key: hmac, iv } = photo.lock;
  for (const secret of [MOBILE.slice(1), "9810000003", "Karan", photo.sent.cdn_url, key, hmac, iv]) {
    expect(JSON.stringify(logs.lines())).not.toContain(secret);
  }
});
