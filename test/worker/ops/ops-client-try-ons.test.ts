// A person's try-ons on their page in the console (src/routes/ops/client-photos.ts): which are listed and what is still
// held of each, and an image served only within a logged opening. NOW is Monday 21 September 2026, 12 noon in India.
// Every name and number is made up, and the "photographs" are synthetic.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { App } from "../../../src/http/context.ts";
import { DAY_MS, MINUTE_MS } from "../../../src/lib/durations.ts";
import { auditFailsFor } from "../audit-fails.ts";
import { aVisit } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { insertJob } from "../tryon-fixtures.ts";
import { MOBILE, OTHER, person, PERSON } from "./ops-clients-fixtures.ts";

const HELD = "77777777-7777-4777-8777-777777777771";
const LOOK_GONE = "77777777-7777-4777-8777-777777777772";
const ALL_GONE = "77777777-7777-4777-8777-777777777773";
const NOT_PROVED = "77777777-7777-4777-8777-777777777774";
const LEFT = "77777777-7777-4777-8777-777777777775";

let ops: App;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

/** A look made this long ago with their proved number: its small copy held as long as it is, for 14 days. */
const aLook = (id: string, madeAgo: number, over: Record<string, string | null> = {}) =>
  insertJob({
    ...{ id, person_id: PERSON, created_at: ago(madeAgo), uploaded_at: ago(madeAgo), number_proved_at: ago(madeAgo) },
    ...{ state: "ready", stage: "crown", result_key: `results/${id}`, copy_key: `tryons/${id}/before.jpg` },
    ...{ upload_deleted_at: ago(madeAgo - 65 * MINUTE_MS), expires_at: ago(madeAgo - 14 * DAY_MS), ...over },
  });

const listed = async () =>
  (await (await request(ops, `/api/clients/${PERSON}/photos`)).json<{ try_ons: { id: string }[] }>()).try_ons;
const image = (id: string, which: "photo" | "look", of = PERSON, bindings = {}) =>
  request(ops, `/api/clients/${of}/try-ons/${id}/${which}`, {}, bindings);
const views = () =>
  env.DB.prepare("SELECT actor, subject_id FROM audit_log WHERE action = 'photo.view'")
    .all()
    .then(({ results }) => results);

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await person(PERSON, "Rohit Malhotra", MOBILE);
});

describe("a person's try-ons, with their photographs", () => {
  it("are listed newest first with what was chosen, and what is still held of each", async () => {
    await aLook(HELD, DAY_MS);
    await aLook(LOOK_GONE, 20 * DAY_MS, { state: "expired", hair_color: "black", kept_at: ago(6 * DAY_MS) });
    await aLook(ALL_GONE, 40 * DAY_MS, { state: "expired", stage: null, copy_key: null });
    // They booked, so the photograph of the one kept is held past its look's day.
    await aVisit({ person_id: PERSON, type: "first_fit", status: "scheduled", first_seen_at: ago(5 * DAY_MS) });

    expect(await listed()).toEqual([
      { id: HELD, made_on: "2026-09-20", stage: "crown", colour: null, photo: true, look: true },
      { id: LOOK_GONE, made_on: "2026-09-01", stage: "crown", colour: "black", photo: true, look: false },
      { id: ALL_GONE, made_on: "2026-08-12", stage: null, colour: null, photo: false, look: false },
    ]);
    expect(await views()).toEqual([]);
  });

  it("leave out one claimed without a proved number, one that failed, one being made, one left before its look was asked for, and anyone else's", async () => {
    await person(OTHER, "Vikram Sethi", "+919810000002");
    await aLook(NOT_PROVED, DAY_MS, { number_proved_at: null });
    await aLook(HELD, DAY_MS, { state: "failed", result_key: null });
    await aLook(LEFT, 2 * DAY_MS, { state: "expired", result_key: null });
    await aLook(LOOK_GONE, MINUTE_MS, { state: "rendering", result_key: null });
    await aLook(ALL_GONE, DAY_MS, { person_id: OTHER });
    expect(await listed()).toEqual([]);
  });
});

describe("GET /api/clients/{id}/try-ons/{try_on_id}/{image}", () => {
  beforeEach(async () => {
    await aLook(HELD, DAY_MS);
    await env.CLIENT_PHOTOS.put(`tryons/${HELD}/before.jpg`, new Uint8Array([1, 2, 3]));
    await env.RESULTS.put(`results/${HELD}`, new Uint8Array([4, 5]), { httpMetadata: { contentType: "image/png" } });
  });

  it("logs the opening before the image, once for both", async () => {
    const photo = await image(HELD, "photo");
    expect(photo.status).toBe(200);
    expect(photo.headers.get("Content-Type")).toBe("image/jpeg");
    expect(photo.headers.get("Cache-Control")).toBe("private, no-store");
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(await views()).toEqual([{ actor: "ops@localhost", subject_id: PERSON }]);

    const look = await image(HELD, "look");
    expect(look.headers.get("Content-Type")).toBe("image/png");
    expect(new Uint8Array(await look.arrayBuffer())).toEqual(new Uint8Array([4, 5]));
    expect(await views()).toHaveLength(1);
  });

  it("serves nothing when the opening cannot be logged", async () => {
    const answer = await image(HELD, "look", PERSON, { DB: auditFailsFor(env.DB, "photo.view") });
    expect(answer.status).toBe(503);
    expect(await answer.json()).toMatchObject({ error: { code: "unavailable" } });
  });

  it("answers 404, unlogged, for one deleted, one with no proved number, and one asked for as another person's", async () => {
    await person(OTHER, "Vikram Sethi", "+919810000002");
    await aLook(LOOK_GONE, 20 * DAY_MS, { state: "expired" });
    await aLook(NOT_PROVED, DAY_MS, { number_proved_at: null });
    for (const answer of [
      await image(LOOK_GONE, "look"),
      await image(NOT_PROVED, "look"),
      await image(HELD, "photo", OTHER),
    ])
      expect(answer.status).toBe(404);
    expect(await views()).toEqual([]);
  });
});
