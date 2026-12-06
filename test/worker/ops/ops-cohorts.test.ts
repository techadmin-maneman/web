// The PostHog cohorts on the ops surface (src/routes/ops/cohorts.ts): Growth › Cohorts, a cohort's page and a client's
// use, as the console reads them; the reads themselves are tested in test/worker/analytics/usage-console.test.ts.
// NOW is Monday 21 September 2026, 12 noon in India. Every name and number is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { keyPeople } from "../../../src/domain/analytics/usage-key.ts";
import type { App } from "../../../src/http/context.ts";
import {
  appFor,
  captureLogs,
  fakeDependencies,
  fakeFetch,
  json,
  LOCAL_SETTINGS,
  markDatabase,
  NOW,
  request,
} from "../helpers.ts";
import { OTHER, PERSON, MOBILE, person } from "./ops-clients-fixtures.ts";

const AT = NOW.toISOString();
let ops: App;

beforeEach(async () => {
  captureLogs();
  ops = appFor("local", fakeDependencies(), {}, "ops");
  await markDatabase();
  await person(PERSON, "Rohit Malhotra", MOBILE);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (41, 'Booked, never paid', 5, ?1)",
    ).bind(AT),
    env.DB.prepare(
      "INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (41, ?1, '2026-09-20T06:00:00.000Z')",
    ).bind(PERSON),
  ]);
});

describe("GET /api/cohorts", () => {
  it("lists each open cohort with its members now and those who joined today", async () => {
    const res = await request(ops, "/api/cohorts");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      cohorts: [{ id: 41, name: "Booked, never paid", posthog_count: 5, synced_at: AT, members: 1, joined_today: 0 }],
    });
  });
});

describe("GET /api/cohorts/{id}", () => {
  it("gives the cohort and its members", async () => {
    await env.DB.prepare("UPDATE people SET contactable = 1 WHERE id = ?1").bind(PERSON).run();
    const res = await request(ops, "/api/cohorts/41");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      cohort: { id: 41, name: "Booked, never paid" },
      members: [{ id: PERSON, name: "Rohit Malhotra", joined_at: "2026-09-20T06:00:00.000Z", reach: "call" }],
    });
  });

  it("finds no cohort that is not marked for the console", async () => {
    expect((await request(ops, "/api/cohorts/42")).status).toBe(404);
  });
});

describe("GET /api/clients/{id}/usage", () => {
  // Local and staging run the stub, which has no project to link to.
  it("gives the client's cohorts, and no PostHog page from the stub", async () => {
    const before = await (await request(ops, `/api/clients/${PERSON}/usage`)).json();
    expect(before).toEqual({
      measured: true,
      cohorts: [{ id: 41, name: "Booked, never paid", joined_at: "2026-09-20T06:00:00.000Z" }],
      actions: [],
      person_url: null,
    });

    await keyPeople(env.DB, "the secret the keys are made with, long enough", [PERSON], NOW);
    const after = await (await request(ops, `/api/clients/${PERSON}/usage`)).json();
    expect(after).toMatchObject({ actions: [], person_url: null });
  });

  it("still gives the client's cohorts, with no actions, when PostHog cannot be read", async () => {
    await person(OTHER, "Asha Rao", "+919810000002");
    await env.DB.prepare("INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (41, ?1, ?2)")
      .bind(OTHER, AT)
      .run();
    const key = (await keyPeople(env.DB, "the secret the keys are made with, long enough", [OTHER], NOW)).get(OTHER);
    const { fetch } = fakeFetch({ "https://eu.posthog.com/": () => json({ code: "error" }, 503) });
    const live = appFor(
      "local",
      fakeDependencies({ fetch }),
      { usage: { ...LOCAL_SETTINGS.usage, token: "phc_test_token", apiKey: "worker-key" } },
      "ops",
      { POSTHOG_PROVIDER: "posthog" },
    );

    expect(await (await request(live, `/api/clients/${OTHER}/usage`)).json()).toEqual({
      measured: true,
      cohorts: [{ id: 41, name: "Booked, never paid", joined_at: AT }],
      actions: null,
      person_url: `https://eu.posthog.com/project/384810/person/${String(key)}`,
    });
  });

  it("finds no client it does not know", async () => {
    expect((await request(ops, "/api/clients/00000000-0000-4000-8000-000000000000/usage")).status).toBe(404);
  });
});
