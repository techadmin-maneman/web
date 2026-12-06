// Reading PostHog under the Worker's own key (src/providers/posthog/posthog-reads.ts): the cohorts marked for the
// console, a cohort's keys and a key's latest actions, in the shapes the spike saw (docs/posthog/SPIKE.md, "PR 2").
// Nothing here is a real person or number.

import { describe, expect, it } from "vitest";
import { createLogger } from "../../../src/log.ts";
import { createPostHogUsage } from "../../../src/providers/posthog/posthog.ts";
import { fakeFetch, json } from "../helpers.ts";

const log = createLogger();

const SETTINGS = { token: "phc_test_token", projectId: 384810, apiKey: "worker-key" };
const KEY = "0123456789abcdef0123456789abcdef";
const API = "https://eu.posthog.com/api/projects/384810";

const cohort = (id: number, name: string, description: string, deleted = false) => ({
  id,
  name,
  description,
  deleted,
  count: 12,
  is_static: false,
  is_calculating: false,
  last_calculation: "2026-12-05T21:12:00.576328Z",
});

const queried = (calls: readonly { body: string | null }[]) =>
  (JSON.parse(calls[0]?.body ?? "{}") as { query: { kind: string; query: string; values?: Record<string, string> } })
    .query;

describe("PostHog's cohorts for the console", () => {
  it("are the ones marked [console] and not deleted, read under the Worker's key", async () => {
    const { fetch, calls } = fakeFetch({
      [`${API}/cohorts/`]: () =>
        json({
          count: 3,
          next: null,
          results: [
            cohort(41, "Booked, never paid", "Clients who booked a consultation [console]"),
            cohort(42, "Internal / Test users", "People who are internal team members or test users."),
            cohort(43, "Old", "[console]", true),
          ],
        }),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts()).toEqual({
      kind: "read",
      value: [
        {
          id: 41,
          name: "Booked, never paid",
          count: 12,
          calculatedAt: "2026-12-05T21:12:00.576328Z",
          calculating: false,
        },
      ],
    });
    expect(calls.map(({ method, url }) => [method, url])).toEqual([["GET", `${API}/cohorts/?limit=100`]]);
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer worker-key");
  });

  it("wait, with no call, while the Worker has no key", async () => {
    const { fetch, calls } = fakeFetch({});
    const platform = createPostHogUsage({ ...SETTINGS, apiKey: null }, { fetch, log });

    expect(await platform.consoleCohorts()).toEqual({ kind: "held", error: "no_api_key" });
    expect(await platform.cohortKeys(41)).toEqual({ kind: "held", error: "no_api_key" });
    expect(await platform.recentEvents(KEY)).toEqual({ kind: "held", error: "no_api_key" });
    expect(calls).toEqual([]);
  });

  it.each([
    [401, "held"],
    [403, "held"],
    [503, "failed"],
  ])("answer a %i as %s", async (status, kind) => {
    const { fetch } = fakeFetch({ [`${API}/`]: () => json({ code: "permission_denied" }, status) });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts()).toMatchObject({ kind });
  });
});

describe("a cohort's keys", () => {
  it("come from one query, which carries the cohort's number and nothing else of ours", async () => {
    const { fetch, calls } = fakeFetch({
      [`${API}/query/`]: () =>
        json({ columns: ["distinct_id"], results: [[KEY], ["fedcba9876543210fedcba9876543210"]] }),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).cohortKeys(41)).toEqual({
      kind: "read",
      value: [KEY, "fedcba9876543210fedcba9876543210"],
    });
    expect(calls.map(({ method, url }) => [method, url])).toEqual([["POST", `${API}/query/`]]);
    expect(queried(calls)).toEqual({
      kind: "HogQLQuery",
      query: "SELECT distinct_id FROM person_distinct_ids WHERE person_id IN COHORT 41 LIMIT 10000",
    });
  });

  it("are gone where PostHog no longer has the cohort", async () => {
    const { fetch } = fakeFetch({
      [`${API}/query/`]: () =>
        json(
          {
            type: "validation_error",
            code: "hogql_query_error",
            detail: "Could not find cohort with ID 41\nTables referenced: person_distinct_ids",
          },
          400,
        ),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).cohortKeys(41)).toEqual({ kind: "gone" });
  });
});

describe("a key's newest events", () => {
  it("are the fifty newest pages and events of our own, the key bound as a value and never written into the query", async () => {
    const { fetch, calls } = fakeFetch({
      [`${API}/query/`]: () =>
        json({
          columns: ["event", "timestamp", "$session_id", "$current_url", "properties"],
          results: [
            [
              "booking_step",
              "2026-12-06T10:15:00.000000Z",
              "0193a7f0-0000-7000-8000-000000000001",
              "https://maneman.in/book",
              JSON.stringify({ step: "form", served: true, $session_id: "0193a7f0-0000-7000-8000-000000000001" }),
            ],
            ["$pageview", "2026-12-06T10:14:00.000000Z", null, "https://maneman.in/", "not json"],
          ],
        }),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).recentEvents(KEY)).toEqual({
      kind: "read",
      value: [
        {
          event: "booking_step",
          at: "2026-12-06T10:15:00.000000Z",
          sessionId: "0193a7f0-0000-7000-8000-000000000001",
          url: "https://maneman.in/book",
          properties: { step: "form", served: true, $session_id: "0193a7f0-0000-7000-8000-000000000001" },
        },
        {
          event: "$pageview",
          at: "2026-12-06T10:14:00.000000Z",
          sessionId: null,
          url: "https://maneman.in/",
          properties: {},
        },
      ],
    });
    const query = queried(calls);
    expect(query.values).toEqual({ key: KEY });
    expect(query.query).not.toContain(KEY);
    expect(query.query).toBe(
      "SELECT event, timestamp, properties.$session_id, properties.$current_url, properties FROM events " +
        "WHERE distinct_id = {key} AND (event = '$pageview' OR NOT startsWith(event, '$')) " +
        "ORDER BY timestamp DESC LIMIT 50",
    );
  });
});
