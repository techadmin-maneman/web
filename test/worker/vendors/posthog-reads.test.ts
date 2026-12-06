// Reading PostHog under the Worker's own key (src/providers/posthog/posthog-reads.ts): the cohorts marked for the
// console, a page at a time; a cohort's keys of ours; and a person's latest actions, in the shapes the spike saw
// (docs/posthog/SPIKE.md, "PR 2"). Nothing here is a real person or number.

import { describe, expect, it } from "vitest";
import { USAGE_KEY_PATTERN } from "../../../src/domain/analytics/usage-key.ts";
import { createLogger } from "../../../src/log.ts";
import { createPostHogUsage } from "../../../src/providers/posthog/posthog.ts";
import { captureLogs, fakeFetch, json } from "../helpers.ts";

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

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts(0)).toEqual({
      kind: "read",
      value: {
        cohorts: [
          {
            id: 41,
            name: "Booked, never paid",
            count: 12,
            calculatedAt: "2026-12-05T21:12:00.576328Z",
            calculating: false,
          },
        ],
        next: null,
        count: 3,
      },
    });
    expect(calls.map(({ method, url }) => [method, url])).toEqual([["GET", `${API}/cohorts/?limit=100&offset=0`]]);
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer worker-key");
  });

  // Marked or not, every cohort PostHog lists counts toward where the next page starts, and toward its count.
  it("come a page at a time, each saying where the next starts and how many PostHog lists", async () => {
    const { fetch, calls } = fakeFetch({
      [`${API}/cohorts/`]: () =>
        json({
          count: 103,
          next: `${API}/cohorts/?limit=100&offset=102`,
          results: [cohort(41, "Booked, never paid", "[console]"), cohort(42, "Unmarked", "")],
        }),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts(100)).toMatchObject({
      kind: "read",
      value: { cohorts: [{ id: 41 }], next: 102, count: 103 },
    });
    expect(calls.map(({ url }) => url)).toEqual([`${API}/cohorts/?limit=100&offset=100`]);
  });

  it("end where PostHog gives no more, whatever it says of a next page", async () => {
    const { fetch } = fakeFetch({
      [`${API}/cohorts/`]: () => json({ next: `${API}/cohorts/?limit=100&offset=100`, results: [] }),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts(100)).toEqual({
      kind: "read",
      value: { cohorts: [], next: null, count: null },
    });
  });

  it("wait, with no call, while the Worker has no key", async () => {
    const { fetch, calls } = fakeFetch({});
    const platform = createPostHogUsage({ ...SETTINGS, apiKey: null }, { fetch, log });

    expect(await platform.consoleCohorts(0)).toEqual({ kind: "held", error: "no_api_key" });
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

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts(0)).toMatchObject({ kind });
  });

  it("are tried again later where PostHog cannot be reached", async () => {
    const { fetch } = fakeFetch({
      [`${API}/`]: () => {
        throw new TypeError("network connection lost");
      },
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts(0)).toMatchObject({ kind: "failed" });
  });

  it("count none in a cohort PostHog has yet to calculate, and take one with no description as unmarked", async () => {
    const { fetch } = fakeFetch({
      [`${API}/cohorts/`]: () =>
        json({
          results: [
            {
              ...cohort(44, "Opened the app, never booked", "[console]"),
              count: null,
              is_calculating: true,
              last_calculation: null,
            },
            { ...cohort(45, "Untitled", ""), description: null },
          ],
        }),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).consoleCohorts(0)).toEqual({
      kind: "read",
      value: {
        cohorts: [{ id: 44, name: "Opened the app, never booked", count: 0, calculatedAt: null, calculating: true }],
        next: null,
        count: null,
      },
    });
  });
});

describe("a cohort's keys", () => {
  // A visitor PostHog never heard our key for has an ID of its own making, which we hold no one for.
  it("are ours alone, in order, from one query carrying the cohort's number and nothing else of ours", async () => {
    const { fetch, calls } = fakeFetch({
      [`${API}/query/`]: () =>
        json({ columns: ["distinct_id"], results: [[KEY], ["fedcba9876543210fedcba9876543210"]] }),
    });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).cohortKeys(41)).toEqual({
      kind: "read",
      value: { keys: [KEY, "fedcba9876543210fedcba9876543210"], whole: true },
    });
    expect(calls.map(({ method, url }) => [method, url])).toEqual([["POST", `${API}/query/`]]);
    expect(queried(calls)).toEqual({
      kind: "HogQLQuery",
      query:
        "SELECT distinct_id FROM person_distinct_ids WHERE person_id IN COHORT 41 " +
        `AND match(distinct_id, '${USAGE_KEY_PATTERN.source}') ORDER BY distinct_id LIMIT 10001`,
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

  // Taken for gone, any refusal would close the cohort and let every member leave.
  it.each([
    [
      "a query PostHog could not run",
      json({ code: "hogql_query_error", detail: "Syntax error at line 1" }, 400),
      "400 hogql_query_error",
    ],
    ["a page in place of an answer", new Response("<html>Bad gateway</html>", { status: 502 }), "502"],
  ])("are tried again later after %s, never taken for gone", async (_case, answer, error) => {
    const { fetch } = fakeFetch({ [`${API}/query/`]: () => answer });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).cohortKeys(41)).toEqual({ kind: "failed", error });
  });

  it("are all of a cohort of ten thousand", async () => {
    const rows = Array.from({ length: 10_000 }, (_, n) => [n.toString(16).padStart(32, "0")]);
    const { fetch } = fakeFetch({ [`${API}/query/`]: () => json({ results: rows }) });

    const answer = await createPostHogUsage(SETTINGS, { fetch, log }).cohortKeys(41);

    expect(answer).toMatchObject({ kind: "read", value: { whole: true } });
  });

  it("stop at ten thousand of a larger one, said to be in part, and say so in the log", async () => {
    const logs = captureLogs();
    const rows = Array.from({ length: 10_001 }, (_, n) => [n.toString(16).padStart(32, "0")]);
    const { fetch } = fakeFetch({ [`${API}/query/`]: () => json({ results: rows }) });

    const answer = await createPostHogUsage(SETTINGS, { fetch, log }).cohortKeys(41);

    expect(answer.kind === "read" && answer.value.keys.length).toBe(10_000);
    expect(answer).toMatchObject({ kind: "read", value: { whole: false } });
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ event: "usage_cohort_truncated", cohort: 41, keys: 10_000 }),
    );
  });

  it("are asked of a cohort by its whole number alone, as it goes into the query's words", async () => {
    const { fetch, calls } = fakeFetch({});

    await expect(createPostHogUsage(SETTINGS, { fetch, log }).cohortKeys(41.5)).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});

describe("PostHog's pages", () => {
  it("are the project's, for links to a person and a recording", () => {
    const { fetch } = fakeFetch({});

    expect(createPostHogUsage(SETTINGS, { fetch, log }).pages).toBe("https://eu.posthog.com/project/384810");
  });
});

describe("a key's newest events", () => {
  // Their person's, so a page opened before PostHog was told the key is theirs too.
  it("are their person's fifty newest pages and events of our own, the key bound as a value and never written into the query", async () => {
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
        "WHERE person_id IN (SELECT person_id FROM person_distinct_ids WHERE distinct_id = {key}) " +
        "AND (event = '$pageview' OR NOT startsWith(event, '$')) ORDER BY timestamp DESC LIMIT 50",
    );
  });

  it("read a row with no address, and properties that are not an object, as having none", async () => {
    const { fetch } = fakeFetch({
      [`${API}/query/`]: () =>
        json({
          results: [
            ["app_opened", "2026-12-06T10:13:00.000000Z", null, null, "[1, 2]"],
            ["app_opened", "2026-12-06T10:12:00.000000Z", null, null, null],
          ],
        }),
    });

    const answer = await createPostHogUsage(SETTINGS, { fetch, log }).recentEvents(KEY);

    expect(answer).toEqual({
      kind: "read",
      value: [
        { event: "app_opened", at: "2026-12-06T10:13:00.000000Z", sessionId: null, url: null, properties: {} },
        { event: "app_opened", at: "2026-12-06T10:12:00.000000Z", sessionId: null, url: null, properties: {} },
      ],
    });
  });

  it("are tried again later where PostHog refuses the query", async () => {
    const { fetch } = fakeFetch({ [`${API}/query/`]: () => json({ code: "throttled" }, 429) });

    expect(await createPostHogUsage(SETTINGS, { fetch, log }).recentEvents(KEY)).toEqual({
      kind: "failed",
      error: "429 throttled",
    });
  });
});
