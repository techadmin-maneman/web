// The app's switch for usage measurement (src/routes/client/usage-choice.ts): on until the client turns it off, each
// change kept as its own row, never written over (docs/posthog/DESIGN.md, 5.6). It is not a consent, being on unless
// turned off, so it has a table of its own.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { usageMeasured } from "../../../src/domain/analytics/usage-choice.ts";
import { openSession } from "../../../src/domain/sign-in/sessions.ts";
import type { App } from "../../../src/http/context.ts";
import { aPerson } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { OLD, ORIGIN, servedPincode } from "./client-profile-fixtures.ts";

let client: App;
let cookie: string;

beforeEach(async () => {
  client = appFor("local", fakeDependencies(), {}, "client");
  await markDatabase();
  await aPerson({ id: "p1", mobile_e164: OLD, contactable: 1 });
  await servedPincode("122018", "Gurgaon");
  cookie = `mm_app=${await openSession(env.DB, { kind: "client", subjectId: "p1", deviceLabel: null, now: NOW })}`;
});

function send(method: string, path: string, body?: unknown) {
  return request(client, path, {
    method,
    headers: { Origin: ORIGIN, "Content-Type": "application/json", Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const me = async () => (await send("GET", "/api/me")).json<{ usage_measured: boolean }>();

const choices = async () =>
  (
    await env.DB.prepare(
      "SELECT measured, source FROM usage_choices WHERE person_id = 'p1' ORDER BY created_at, rowid",
    ).all<{ measured: number; source: string }>()
  ).results;

describe("PATCH /api/me/usage-measurement", () => {
  it("reads usage measurement as on until the client turns it off", async () => {
    expect((await me()).usage_measured).toBe(true);
    expect(await usageMeasured(env.DB, "p1")).toBe(true);
    const answer = await send("PATCH", "/api/me/usage-measurement", { measured: false });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ measured: false, since: NOW.toISOString() });
    expect(await usageMeasured(env.DB, "p1")).toBe(false);
    expect((await me()).usage_measured).toBe(false);
  });

  it("keeps every change, never overwriting one, and no repeat of the state it holds", async () => {
    await send("PATCH", "/api/me/usage-measurement", { measured: false });
    await send("PATCH", "/api/me/usage-measurement", { measured: false });
    await send("PATCH", "/api/me/usage-measurement", { measured: true });
    expect(await choices()).toEqual([
      { measured: 0, source: "app_profile" },
      { measured: 1, source: "app_profile" },
    ]);
    expect(await usageMeasured(env.DB, "p1")).toBe(true);
  });

  it("turns a repeat of on, while it was never turned off, into no row", async () => {
    const answer = await send("PATCH", "/api/me/usage-measurement", { measured: true });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ measured: true, since: null });
    expect(await choices()).toEqual([]);
  });

  it("refuses a change written over or taken back", async () => {
    await send("PATCH", "/api/me/usage-measurement", { measured: false });
    await expect(env.DB.prepare("UPDATE usage_choices SET measured = 1").run()).rejects.toThrow(/append-only/);
    await expect(env.DB.prepare("DELETE FROM usage_choices").run()).rejects.toThrow(/append-only/);
  });

  it("refuses a caller with no session, and a body that is not a yes or no", async () => {
    const none = await request(client, "/api/me/usage-measurement", {
      method: "PATCH",
      headers: { Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ measured: false }),
    });
    expect(none.status).toBe(401);
    expect((await send("PATCH", "/api/me/usage-measurement", { measured: "no" })).status).toBe(400);
  });
});
