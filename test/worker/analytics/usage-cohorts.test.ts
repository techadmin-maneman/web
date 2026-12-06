// The console's cohorts from PostHog (src/domain/analytics/usage-cohorts.ts): each cohort Growth marked "[console]",
// its members read again once PostHog has calculated it again; its keys matched to our clients, erased, test and
// unmeasured ones left out; a client found joins, one no longer found leaves; a cohort unmarked or gone closes
// (docs/posthog/DESIGN.md). NOW is Monday 21 September 2026, 12 noon in India. Nothing here is a real person or number.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { syncCohorts } from "../../../src/domain/analytics/usage-cohorts.ts";
import { recordUsageChoice } from "../../../src/domain/analytics/usage-choice.ts";
import { keyPeople } from "../../../src/domain/analytics/usage-key.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { UsageCohort, UsagePlatform } from "../../../src/providers/posthog/index.ts";
import { createStubUsage } from "../../../src/providers/posthog/stub.ts";
import { aPerson } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../helpers.ts";

const SECRET = "the secret the keys are made with, long enough";
const HOUR = 60 * 60_000;
const UNKNOWN = "ffffffffffffffffffffffffffffffff";
const log = createLogger();

const CALCULATED = "2026-09-21T03:00:00.000Z";
const marked = (over: Partial<UsageCohort> = {}): UsageCohort => ({
  id: 41,
  name: "Booked, never paid",
  count: 3,
  calculatedAt: CALCULATED,
  calculating: false,
  ...over,
});

/** PostHog as each test sets it: the cohorts it lists and each one's keys; and which cohorts' keys were read. */
function posthog(cohorts: UsageCohort[], keys: Record<number, string[] | "gone">) {
  const state = { cohorts, keys, reads: [] as number[] };
  const platform: UsagePlatform = {
    ...createStubUsage(log),
    consoleCohorts: () => Promise.resolve({ kind: "read", value: state.cohorts }),
    cohortKeys: (id) => {
      state.reads.push(id);
      const found = state.keys[id];
      return Promise.resolve(found === "gone" ? { kind: "gone" } : { kind: "read", value: found ?? [] });
    },
  };
  return { platform, state };
}

const sync = (platform: UsagePlatform, now = NOW, calls = 100) =>
  syncCohorts(env.DB, platform, { now, budget: createCallBudget(calls), log });

let mobile = 0;
async function keyed(): Promise<{ id: string; key: string }> {
  mobile += 1;
  const { id = "" } = await aPerson({ mobile_e164: `+9198100${String(10000 + mobile)}` });
  const key = (await keyPeople(env.DB, SECRET, [id], NOW)).get(id) ?? "";
  return { id, key };
}

const members = async (cohortId = 41) =>
  (
    await env.DB.prepare(
      "SELECT person_id, joined_at, left_at FROM usage_cohort_members WHERE cohort_id = ?1 ORDER BY joined_at, person_id",
    )
      .bind(cohortId)
      .all<{ person_id: string; joined_at: string; left_at: string | null }>()
  ).results;

const cohortRow = (id = 41) =>
  env.DB.prepare(
    "SELECT name, posthog_count, calculated_at, synced_at, removed_at FROM usage_cohorts WHERE posthog_id = ?1",
  )
    .bind(id)
    .first();

const at = (date: Date) => date.toISOString();

beforeEach(async () => {
  await markDatabase();
});

describe("the cohort sync", () => {
  it("keeps each marked cohort and the clients found in it; a key we hold no one for is in PostHog's number only", async () => {
    const [a, b] = [await keyed(), await keyed()];
    const { platform } = posthog([marked()], { 41: [a.key, b.key, UNKNOWN] });

    expect(await sync(platform)).toEqual({ cohorts: 1, joined: 2, left: 0, unmatched: 1 });
    expect(await cohortRow()).toEqual({
      name: "Booked, never paid",
      posthog_count: 3,
      calculated_at: CALCULATED,
      synced_at: at(NOW),
      removed_at: null,
    });
    expect(await members()).toEqual(
      [a.id, b.id].sort().map((person_id) => ({ person_id, joined_at: at(NOW), left_at: null })),
    );
  });

  it.each([
    [
      "erased",
      (id: string) => env.DB.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(id, at(NOW)).run(),
    ],
    ["a test record", (id: string) => env.DB.prepare("UPDATE people SET test_record = 1 WHERE id = ?1").bind(id).run()],
    [
      "measurement turned off",
      (id: string) =>
        recordUsageChoice(env.DB, { personId: id, measured: false, source: "app_profile", at: NOW }).run(),
    ],
  ])("leaves out a client %s", async (_, make) => {
    const client = await keyed();
    await make(client.id);
    const { platform } = posthog([marked()], { 41: [client.key] });

    expect(await sync(platform)).toMatchObject({ joined: 0, unmatched: 1 });
    expect(await members()).toEqual([]);
  });

  it("reads a cohort's members again only once PostHog has calculated it again, and not while it calculates", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked()], { 41: [client.key] });

    await sync(platform);
    await sync(platform, new Date(NOW.getTime() + HOUR));
    expect(state.reads).toEqual([41]);

    state.cohorts = [marked({ calculatedAt: "2026-09-21T09:00:00.000Z", calculating: true })];
    await sync(platform, new Date(NOW.getTime() + 2 * HOUR));
    expect(state.reads).toEqual([41]);

    state.cohorts = [marked({ calculatedAt: "2026-09-21T09:00:00.000Z" })];
    await sync(platform, new Date(NOW.getTime() + 3 * HOUR));
    expect(state.reads).toEqual([41, 41]);
  });

  it("lets a client no longer found leave, and one found again join anew", async () => {
    const [a, b] = [await keyed(), await keyed()];
    const { platform, state } = posthog([marked()], { 41: [a.key, b.key] });
    await sync(platform);

    const later = new Date(NOW.getTime() + HOUR);
    state.cohorts = [marked({ calculatedAt: at(later) })];
    state.keys = { 41: [b.key] };
    expect(await sync(platform, later)).toMatchObject({ joined: 0, left: 1 });

    const again = new Date(NOW.getTime() + 2 * HOUR);
    state.cohorts = [marked({ calculatedAt: at(again) })];
    state.keys = { 41: [a.key, b.key] };
    expect(await sync(platform, again)).toMatchObject({ joined: 1, left: 0 });

    expect((await members()).filter(({ person_id }) => person_id === a.id)).toEqual([
      { person_id: a.id, joined_at: at(NOW), left_at: at(later) },
      { person_id: a.id, joined_at: at(again), left_at: null },
    ]);
  });

  it("closes a cohort no longer marked, or gone from PostHog, its members leaving; marked again, it opens", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked(), marked({ id: 42, name: "Paid, never fitted" })], {
      41: [client.key],
      42: [client.key],
    });
    await sync(platform);

    const later = new Date(NOW.getTime() + HOUR);
    state.cohorts = [marked({ calculatedAt: at(later) })];
    state.keys = { 41: "gone" };
    expect(await sync(platform, later)).toMatchObject({ cohorts: 0, left: 2 });
    expect(await cohortRow(41)).toMatchObject({ removed_at: at(later) });
    expect(await cohortRow(42)).toMatchObject({ removed_at: at(later) });
    expect([...(await members(41)), ...(await members(42))].map(({ left_at }) => left_at)).toEqual([
      at(later),
      at(later),
    ]);

    const again = new Date(NOW.getTime() + 2 * HOUR);
    state.cohorts = [marked({ id: 42, name: "Paid, never fitted", calculatedAt: at(again) })];
    state.keys = { 42: [client.key] };
    await sync(platform, again);
    expect(await cohortRow(42)).toMatchObject({ removed_at: null });
    expect((await members(42)).at(-1)).toEqual({ person_id: client.id, joined_at: at(again), left_at: null });
  });

  it("keeps a cohort it had no calls left to read as it stood, for the next run", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked(), marked({ id: 42, name: "Paid, never fitted" })], {
      41: [client.key],
      42: [client.key],
    });
    await sync(platform);

    const later = new Date(NOW.getTime() + HOUR);
    state.cohorts = state.cohorts.map((cohort) => ({ ...cohort, calculatedAt: at(later) }));
    state.keys = { 41: [], 42: [] };
    expect(await sync(platform, later, 2)).toMatchObject({ cohorts: 1, left: 1 });
    expect(await cohortRow(42)).toMatchObject({ removed_at: null, calculated_at: CALCULATED });
    expect(await members(42)).toEqual([{ person_id: client.id, joined_at: at(NOW), left_at: null }]);
  });

  it("keeps a cohort whose members PostHog could not give as it stood, and reads it again on the next run", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked()], { 41: [client.key] });
    await sync(platform);

    const later = new Date(NOW.getTime() + HOUR);
    state.cohorts = [marked({ calculatedAt: at(later) })];
    state.keys = { 41: [] };
    const failing: UsagePlatform = {
      ...platform,
      cohortKeys: () => Promise.resolve({ kind: "failed", error: "502" }),
    };
    expect(await sync(failing, later)).toMatchObject({ cohorts: 1, joined: 0, left: 0 });
    expect(await cohortRow()).toMatchObject({ removed_at: null, calculated_at: CALCULATED });
    expect(await members()).toEqual([{ person_id: client.id, joined_at: at(NOW), left_at: null }]);

    state.reads = [];
    expect(await sync(platform, later)).toMatchObject({ left: 1 });
    expect(state.reads).toEqual([41]);
  });

  it("changes nothing when PostHog cannot be read", async () => {
    const { platform } = posthog([marked()], {});
    const held: UsagePlatform = {
      ...platform,
      consoleCohorts: () => Promise.resolve({ kind: "held", error: "no_api_key" }),
    };

    expect(await sync(held)).toBeNull();
    expect(await cohortRow()).toBeNull();
  });
});
