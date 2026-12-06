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

type Keys = string[] | "gone" | { readonly part: string[] };

/**
 * PostHog as each test sets it: the cohorts it lists, `page` to a page, and each one's keys, all of them or `part`;
 * and which cohorts' keys were read.
 */
function posthog(cohorts: UsageCohort[], keys: Record<number, Keys>) {
  const state = { cohorts, keys, page: 100, reads: [] as number[] };
  const platform: UsagePlatform = {
    ...createStubUsage(log),
    consoleCohorts: (from) => {
      const next = from + state.page < state.cohorts.length ? from + state.page : null;
      const cohorts = state.cohorts.slice(from, from + state.page);
      return Promise.resolve({ kind: "read", value: { cohorts, next, count: state.cohorts.length } });
    },
    cohortKeys: (id) => {
      state.reads.push(id);
      const found = state.keys[id] ?? [];
      if (found === "gone") return Promise.resolve({ kind: "gone" });
      const value = Array.isArray(found) ? { keys: found, whole: true } : { keys: found.part, whole: false };
      return Promise.resolve({ kind: "read", value });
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
    expect(await cohortRow(42)).toMatchObject({ removed_at: null, calculated_at: CALCULATED, synced_at: at(NOW) });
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
    expect(await cohortRow()).toMatchObject({ removed_at: null, calculated_at: CALCULATED, synced_at: at(NOW) });
    expect(await members()).toEqual([{ person_id: client.id, joined_at: at(NOW), left_at: null }]);

    state.reads = [];
    expect(await sync(platform, later)).toMatchObject({ left: 1 });
    expect(state.reads).toEqual([41]);
  });

  it("reads every page of PostHog's cohorts, each a call", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked(), marked({ id: 42, name: "Paid, never fitted" })], {
      41: [client.key],
      42: [client.key],
    });
    state.page = 1;

    expect(await sync(platform, NOW, 1)).toBeNull();
    expect(await cohortRow(41)).toBeNull();
    expect(await sync(platform, NOW, 4)).toMatchObject({ cohorts: 2, joined: 2 });
  });

  it("closes nothing when a later page of PostHog's cohorts cannot be read", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked(), marked({ id: 42, name: "Paid, never fitted" })], {
      41: [client.key],
      42: [client.key],
    });
    await sync(platform);
    state.page = 1;
    const later = new Date(NOW.getTime() + HOUR);
    const failing: UsagePlatform = {
      ...platform,
      consoleCohorts: (from) =>
        from === 0 ? platform.consoleCohorts(from) : Promise.resolve({ kind: "failed", error: "502" }),
    };

    expect(await sync(failing, later)).toBeNull();
    expect(await cohortRow(42)).toMatchObject({ removed_at: null });
    expect(await members(42)).toEqual([{ person_id: client.id, joined_at: at(NOW), left_at: null }]);
  });

  it("closes nothing when PostHog's cohorts change between one page and the next", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked(), marked({ id: 42, name: "Paid, never fitted" })], {
      41: [client.key],
      42: [client.key],
    });
    await sync(platform);
    state.page = 1;
    // 41 is deleted once the first page is read, so 42 moves up to a place already read.
    const moving: UsagePlatform = {
      ...platform,
      consoleCohorts: async (from) => {
        const page = await platform.consoleCohorts(from);
        if (from === 0) state.cohorts = state.cohorts.slice(1);
        return page;
      },
    };

    expect(await sync(moving, new Date(NOW.getTime() + HOUR))).toBeNull();
    expect(await cohortRow(42)).toMatchObject({ removed_at: null });
    expect(await members(42)).toEqual([{ person_id: client.id, joined_at: at(NOW), left_at: null }]);
  });

  it("dates a cohort to the run that last found its members as PostHog has them, and none before", async () => {
    const client = await keyed();
    const { platform, state } = posthog([marked({ calculatedAt: null, calculating: true })], { 41: [client.key] });
    await sync(platform);
    expect(await cohortRow()).toMatchObject({ synced_at: null });

    const read = new Date(NOW.getTime() + HOUR);
    const unchanged = new Date(NOW.getTime() + 2 * HOUR);
    const unread = new Date(NOW.getTime() + 3 * HOUR);
    state.cohorts = [marked()];
    await sync(platform, read);
    expect(await cohortRow()).toMatchObject({ synced_at: at(read) });

    await sync(platform, unchanged);
    expect(await cohortRow()).toMatchObject({ synced_at: at(unchanged) });

    state.cohorts = [marked({ calculatedAt: at(unread), calculating: true })];
    await sync(platform, unread);
    expect(await cohortRow()).toMatchObject({ synced_at: at(unchanged) });
  });

  it("lets no one leave a cohort PostHog gave in part, and reads it again on the next run", async () => {
    const [a, b, c] = [await keyed(), await keyed(), await keyed()];
    const { platform, state } = posthog([marked()], { 41: [a.key, b.key] });
    await sync(platform);

    const later = new Date(NOW.getTime() + HOUR);
    state.cohorts = [marked({ calculatedAt: at(later) })];
    state.keys = { 41: { part: [b.key, c.key] } };
    state.reads = [];
    expect(await sync(platform, later)).toMatchObject({ joined: 1, left: 0 });
    expect((await members()).filter(({ left_at }) => left_at === null)).toHaveLength(3);
    expect(await cohortRow()).toMatchObject({ calculated_at: CALCULATED, synced_at: at(NOW) });

    await sync(platform, later);
    expect(state.reads).toEqual([41, 41]);
  });

  // Erased between the run's read of who is measured and its write of who joined.
  it("lets no one join who was erased while the run read PostHog", async () => {
    const client = await keyed();
    const { platform } = posthog([marked()], { 41: [client.key] });
    const erasing = new Proxy(env.DB, {
      get(target, property, receiver) {
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            await target.prepare("UPDATE people SET erased_at = ?2 WHERE id = ?1").bind(client.id, at(NOW)).run();
            return target.batch(statements);
          };
        }
        const value: unknown = Reflect.get(target, property, receiver);
        return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
      },
    });

    expect(await syncCohorts(erasing, platform, { now: NOW, budget: createCallBudget(100), log })).toMatchObject({
      joined: 0,
    });
    expect(await members()).toEqual([]);
  });

  it("forgets a client's cohorts the moment they turn measurement off", async () => {
    const client = await keyed();
    const { platform } = posthog([marked()], { 41: [client.key] });
    await sync(platform);

    await recordUsageChoice(env.DB, { personId: client.id, measured: false, source: "app_profile", at: NOW }).run();

    expect(await members()).toEqual([]);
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
