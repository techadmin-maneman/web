// The key a person is measured under (src/domain/analytics/usage-key.ts): handed to the page only once their number
// is proved or they are signed in, the same key the reporting copy knows them by, and checked before a page reuses
// it, so an erased person, a test record or a client who turned measurement off is never joined to a visit again
// (docs/posthog/DESIGN.md).

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clientKeys } from "../../../src/domain/analytics/client-key.ts";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { keyPeople, keyStillMeasured, usageKeyFor } from "../../../src/domain/analytics/usage-key.ts";
import { aPerson } from "../fixtures/index.ts";
import { appFor, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";

const SECRET = "the secret the keys are made with, long enough";
const ORIGIN = "https://maneman.test";

async function person(id: string, extra: { test?: true; erased?: true } = {}): Promise<void> {
  await aPerson({
    id,
    contactable: 1,
    test_record: extra.test ? 1 : 0,
    erased_at: extra.erased ? NOW.toISOString() : null,
  });
}

const turnedOff = (personId: string) =>
  recordUsageChoice(env.DB, { personId, measured: false, source: "app_profile", at: NOW }).run();

const keyRows = async () =>
  (await env.DB.prepare("SELECT person_id FROM usage_keys ORDER BY person_id").all<{ person_id: string }>()).results;

beforeEach(async () => {
  await markDatabase();
  await person("p1");
});

describe("usageKeyFor", () => {
  it("hands a client their warehouse key and keeps it for the way back", async () => {
    const key = await usageKeyFor(env.DB, SECRET, "p1", NOW);
    expect(key).toBe((await clientKeys(SECRET, ["p1"])).get("p1"));
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    const kept = await env.DB.prepare("SELECT person_id FROM usage_keys WHERE usage_key = ?1")
      .bind(key)
      .first("person_id");
    expect(kept).toBe("p1");
    // Asked again, the same key, and no second row.
    expect(await usageKeyFor(env.DB, SECRET, "p1", NOW)).toBe(key);
    expect(await keyRows()).toEqual([{ person_id: "p1" }]);
  });

  it.each([
    ["a test record", () => person("p2", { test: true })],
    ["an erased client", () => person("p2", { erased: true })],
    ["a client who turned measurement off", () => person("p2").then(() => turnedOff("p2"))],
  ])("hands %s no key", async (_who, made) => {
    await made();
    expect(await usageKeyFor(env.DB, SECRET, "p2", NOW)).toBeNull();
    expect(await keyRows()).toEqual([]);
  });

  it("hands no key where PostHog has no secret to make one with", async () => {
    expect(await usageKeyFor(env.DB, null, "p1", NOW)).toBeNull();
    expect(await keyRows()).toEqual([]);
  });
});

describe("keyStillMeasured", () => {
  it("answers true for a client still measured", async () => {
    const key = await usageKeyFor(env.DB, SECRET, "p1", NOW);
    expect(await keyStillMeasured(env.DB, key ?? "")).toBe(true);
  });

  it.each([
    [
      "an erased client",
      () => env.DB.prepare("UPDATE people SET erased_at = ?1 WHERE id = 'p1'").bind(NOW.toISOString()).run(),
    ],
    ["a client who turned measurement off", () => turnedOff("p1")],
    ["a test record", () => env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = 'p1'").run()],
  ])("answers the key check for %s with measured false", async (_who, after) => {
    const key = await usageKeyFor(env.DB, SECRET, "p1", NOW);
    await after();
    expect(await keyStillMeasured(env.DB, key ?? "")).toBe(false);
  });

  it("answers false for a key never handed out", async () => {
    const [never] = (await clientKeys(SECRET, ["nobody"])).values();
    expect(await keyStillMeasured(env.DB, never ?? "")).toBe(false);
  });
});

describe("keyPeople", () => {
  it("keys many at once and keeps each once", async () => {
    await person("p2");
    const keys = await keyPeople(env.DB, SECRET, ["p1", "p2", "p1"], NOW);
    expect([...keys.keys()].sort()).toEqual(["p1", "p2"]);
    expect(await keyRows()).toEqual([{ person_id: "p1" }, { person_id: "p2" }]);
  });
});

describe("POST /api/usage/key", () => {
  const check = (key: unknown, bindings: Record<string, unknown> = {}) =>
    request(
      appFor("local", fakeDependencies(), {}, "public"),
      "/api/usage/key",
      {
        method: "POST",
        headers: { Origin: ORIGIN, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
        body: JSON.stringify({ key }),
      },
      bindings,
    );

  it("answers 204 while a key handed out is still in use, and not_found once it is not", async () => {
    const [key] = (await keyPeople(env.DB, SECRET, ["p1"], NOW)).values();
    const answer = await check(key);
    expect(answer.status).toBe(204);
    expect(await answer.text()).toBe("");
    await turnedOff("p1");
    const after = await check(key);
    expect(after.status).toBe(404);
    expect(await after.json()).toMatchObject({ error: { code: "not_found" } });
  });

  it("refuses what is not a key, and an address past its rate", async () => {
    expect((await check("p1")).status).toBe(400);
    const refusing = { limit: () => Promise.resolve({ success: false }) };
    expect((await check("0".repeat(32), { USAGE_FORWARD_LIMIT: refusing })).status).toBe(429);
  });
});
