// The nightly pass of each client's facts (src/domain/analytics/usage-facts.ts): PostHog is told of a keyed client
// whose facts changed since it was last told, and of no one else; never of a test record, an erased client, one who
// stopped sharing or turned measurement off, or one it was told to forget (docs/posthog/DESIGN.md). NOW is Monday 21
// September 2026, 12 noon in India. Nothing here is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { sendChangedFacts } from "../../../src/domain/analytics/usage-facts.ts";
import { keyPeople } from "../../../src/domain/analytics/usage-key.ts";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { UsageEventToSend, UsagePlatform, UsageSendOutcome } from "../../../src/providers/posthog/index.ts";
import { createStubUsage } from "../../../src/providers/posthog/stub.ts";
import { aPerson, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const SECRET = "the secret the keys are made with, long enough";
const DAY = 24 * 60 * 60_000;
const log = createLogger();

/** A platform that answers each batch with what it is given, in turn, and keeps what it was sent. */
function scripted(...answers: UsageSendOutcome[]) {
  const sent: (readonly UsageEventToSend[])[] = [];
  const platform: UsagePlatform = {
    ...createStubUsage(log),
    send(events) {
      sent.push(events);
      return Promise.resolve(answers.shift() ?? { kind: "sent" });
    },
    forget: () => Promise.resolve({ kind: "sent" }),
  };
  return { sent, platform };
}

const pass = async (platform: UsagePlatform, now = NOW, calls = 100) =>
  sendChangedFacts(env.DB, platform, {
    now,
    budget: createCallBudget(calls),
    log,
    inputs: await readOpsInputs(env.DB, now),
  });

/** A client PostHog measures under their key, as one who signed in to the app is. */
async function keyed(mobile: string): Promise<{ id: string; key: string }> {
  const { id = "" } = await aPerson({ mobile_e164: mobile });
  const key = (await keyPeople(env.DB, SECRET, [id], NOW)).get(id) ?? "";
  return { id, key };
}

/** Vikram, keyed, whose first fit was done yesterday: active now, lapsed a year on. */
async function fitted(): Promise<{ id: string; key: string }> {
  const vikram = await keyed("+919810012346");
  const start = new Date(NOW.getTime() - DAY).toISOString();
  await aVisit({ person_id: vikram.id, type: "first_fit", status: "completed", window_start: start });
  return vikram;
}

beforeEach(async () => {
  await markDatabase();
});

describe("the nightly facts pass", () => {
  it("tells PostHog of a client whose stage changed since, and of no one else", async () => {
    await keyed("+919810012345");
    const vikram = await fitted();
    const { sent, platform } = scripted();
    expect(await pass(platform)).toBe(2);
    expect(await pass(platform)).toBe(0);

    const yearOn = new Date(NOW.getTime() + 365 * DAY);
    expect(await pass(platform, yearOn)).toBe(1);
    expect(sent[1]).toHaveLength(1);
    expect(sent[1]?.[0]).toMatchObject({ event: "$set", distinctId: vikram.key, facts: { stage: "fitted" } });
    expect(await pass(platform, yearOn)).toBe(0);
  });

  /** Each client PostHog is never told of, however their facts change. */
  const NEVER: readonly (readonly [string, (personId: string) => Promise<unknown>])[] = [
    ["a test record", (id) => env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(id).run()],
    [
      "an erased client",
      (id) => env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(id, NOW.toISOString()).run(),
    ],
    [
      "a client who stopped sharing",
      (id) =>
        env.DB.prepare(
          `INSERT INTO person_attribution (person_id, attributed_channel, last_touch_channel, sharing_stopped_at, updated_at)
           VALUES (?1, 'meta_ads', 'meta_ads', ?2, ?2)`,
        )
          .bind(id, NOW.toISOString())
          .run(),
    ],
    [
      "a client who turned measurement off",
      (id) => recordUsageChoice(env.DB, { personId: id, measured: false, source: "app_profile", at: NOW }).run(),
    ],
    [
      "a client PostHog was told to forget",
      (id) =>
        env.DB.prepare("UPDATE usage_keys SET forgotten_at = ?2 WHERE person_id = ?1")
          .bind(id, NOW.toISOString())
          .run(),
    ],
  ];

  it.each(NEVER)("never tells it of %s", async (_who, made) => {
    const { id } = await keyed("+919810012345");
    await made(id);
    const { sent, platform } = scripted();

    expect(await pass(platform)).toBe(0);
    expect(sent).toEqual([]);
  });

  it("keeps what a failed batch held for the next night", async () => {
    await keyed("+919810012345");
    const { platform } = scripted({ kind: "failed", error: "503" });

    expect(await pass(platform)).toBe(0);
    expect(await pass(platform)).toBe(1);
  });

  it("stops where the run's calls are spent, and leaves the rest for the next night", async () => {
    await keyed("+919810012345");
    const { sent, platform } = scripted();

    expect(await pass(platform, NOW, 0)).toBe(0);
    expect(sent).toEqual([]);
    expect(await pass(platform)).toBe(1);
  });
});
