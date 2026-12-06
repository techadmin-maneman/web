// Telling PostHog to forget a client (src/domain/analytics/usage-forget.ts): their person, events and recordings, once
// they are erased, when their key is let go too, and each time they turn measurement off; held, ops told once, while
// the Worker has no key for PostHog's API; and never in the way of an erasure, which only leaves the job its key
// (docs/posthog/DESIGN.md). NOW is Monday 21 September 2026, 12 noon in India. Nothing here is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { forgetUsagePeople } from "../../../src/domain/analytics/usage-forget.ts";
import { keyPeople } from "../../../src/domain/analytics/usage-key.ts";
import { erasePerson } from "../../../src/domain/privacy/erasure.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { UsagePlatform, UsageSendOutcome } from "../../../src/providers/posthog/index.ts";
import { createStubUsage } from "../../../src/providers/posthog/stub.ts";
import { aPerson } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const SECRET = "the secret the keys are made with, long enough";
const MINUTE = 60_000;
const log = createLogger();
const later = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

let alerts: { raised: string[]; resolved: string[] };

/** A platform that forgets as it is told, answering with what it is given, in turn, and keeps whom it was told of. */
function scripted(...answers: UsageSendOutcome[]) {
  const forgotten: string[] = [];
  const platform: UsagePlatform = {
    ...createStubUsage(log),
    send: () => Promise.resolve({ kind: "sent" }),
    forget(key) {
      forgotten.push(key);
      return Promise.resolve(answers.shift() ?? { kind: "sent" });
    },
  };
  return { forgotten, platform };
}

const run = (platform: UsagePlatform, now = NOW) =>
  forgetUsagePeople(env.DB, platform, {
    now,
    budget: createCallBudget(100),
    log,
    alerts: {
      alertOnce: (raised) => {
        alerts.raised.push(raised.key);
        return Promise.resolve();
      },
      resolveAlert: (key) => {
        alerts.resolved.push(key);
        return Promise.resolve();
      },
    },
  });

async function keyed(): Promise<{ id: string; key: string }> {
  const { id = "" } = await aPerson({ mobile_e164: "+919810012345" });
  const key = (await keyPeople(env.DB, SECRET, [id], NOW)).get(id) ?? "";
  return { id, key };
}

const keyRow = (personId: string) =>
  env.DB.prepare("SELECT usage_key, forgotten_at FROM usage_keys WHERE person_id = ?1")
    .bind(personId)
    .first<{ usage_key: string; forgotten_at: string | null }>();

const turned = (personId: string, measured: boolean, at: Date) =>
  recordUsageChoice(env.DB, { personId, measured, source: "app_profile", at }).run();

beforeEach(async () => {
  alerts = { raised: [], resolved: [] };
  await markDatabase();
});

describe("forgetting a client in PostHog", () => {
  it("deletes an erased client from PostHog and lets their key go", async () => {
    const client = await keyed();
    await erasePerson({ env, personId: client.id, now: NOW, log });
    const { forgotten, platform } = scripted();

    expect(await run(platform)).toBe(1);
    expect(forgotten).toEqual([client.key]);
    expect(await keyRow(client.id)).toBeNull();
    expect(await run(platform)).toBe(0);
  });

  it("deletes a client who turned measurement off, and again after a later off", async () => {
    const client = await keyed();
    await turned(client.id, false, NOW);
    const { forgotten, platform } = scripted();

    expect(await run(platform, later(1))).toBe(1);
    expect(await keyRow(client.id)).toEqual({ usage_key: client.key, forgotten_at: later(1).toISOString() });
    expect(await run(platform, later(2))).toBe(0);

    await turned(client.id, true, later(3));
    expect(await run(platform, later(4))).toBe(0);
    // Back on, the key may be measured again, and PostHog hears of them afresh.
    expect(await keyRow(client.id)).toMatchObject({ forgotten_at: null });

    await turned(client.id, false, later(5));
    expect(await run(platform, later(6))).toBe(1);
    expect(forgotten).toEqual([client.key, client.key]);
  });

  it("never tells PostHog of a client who is measured", async () => {
    await keyed();
    const { forgotten, platform } = scripted();

    expect(await run(platform)).toBe(0);
    expect(forgotten).toEqual([]);
  });

  it("holds and tells ops once while the Worker has no PostHog key", async () => {
    const client = await keyed();
    await turned(client.id, false, NOW);
    const held = { kind: "held" as const, error: "no_api_key" };
    const { platform } = scripted(held, held);

    expect(await run(platform, later(1))).toBe(0);
    expect(await run(platform, later(16))).toBe(0);
    expect(alerts.raised).toEqual(["usage_forget_held", "usage_forget_held"]);
    expect(await keyRow(client.id)).toMatchObject({ forgotten_at: null });

    expect(await run(platform, later(31))).toBe(1);
    expect(alerts.resolved).toEqual(["usage_forget_held"]);
  });

  it("tries a forget that failed again on the next run", async () => {
    const client = await keyed();
    await turned(client.id, false, NOW);
    const { forgotten, platform } = scripted({ kind: "failed", error: "503" });

    expect(await run(platform, later(1))).toBe(0);
    expect(await run(platform, later(16))).toBe(1);
    expect(forgotten).toEqual([client.key, client.key]);
  });

  it("never holds up an erasure", async () => {
    const client = await keyed();
    const failing: UsagePlatform = {
      ...createStubUsage(log),
      send: () => Promise.reject(new Error("PostHog is down")),
      forget: () => Promise.reject(new Error("PostHog is down")),
    };

    expect(await erasePerson({ env, personId: client.id, now: NOW, log })).not.toBeNull();
    await expect(run(failing)).rejects.toThrow("PostHog is down");
    // The key waits for the next run.
    expect(await keyRow(client.id)).toMatchObject({ usage_key: client.key });
  });
});
