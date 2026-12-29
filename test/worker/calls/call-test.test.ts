// The free times the one test call asks for (src/routes/hooks/call-bookings.tests.ts): by its own token alone, for nobody on record, and
// with nothing written but the count. NOW is Monday 5 October 2026. Everyone in it is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { heldFor } from "../../../src/routes/hooks/call-bookings.tests.ts";
import { appFor, fakeDependencies, request } from "../helpers.ts";
import { type Answer, CARE, FRIDAY, rings, SERVED, setUp } from "./asked-on-a-call.ts";
import { heldAt } from "./slow-database.ts";
import { NOW, run } from "./someone-to-call.ts";

const TOKEN = "a-token-of-the-test-call-of-forty-letters";
const REFERENCE = "6f1c0a52-0000-4000-8000-000000000001.1";

let logs: ReturnType<typeof setUp> extends Promise<infer Logs> ? Logs : never;
beforeEach(async () => {
  logs = await setUp();
});

interface By {
  readonly token?: string;
  /** What is set; null for none, as in production. */
  readonly set?: string | null;
  readonly address?: string;
  readonly db?: D1Database;
  /** How long the answer takes to work out, in ms. */
  readonly takes?: number;
}
const alerts: string[] = [];
async function asks(asked: unknown, { token = TOKEN, set = TOKEN, address = "203.0.113.9", db, takes = 0 }: By = {}) {
  let times = 0;
  const deps = fakeDependencies({
    // The first is when it came in.
    now: () => new Date(NOW.getTime() + ((times += 1) > 1 ? takes : 0)),
    alertOnce: ({ key }) => {
      alerts.push(key);
      return Promise.resolve();
    },
  });
  const body = typeof asked === "string" ? asked : JSON.stringify(asked);
  const response = await request(
    appFor("local", deps, { callTestToken: set }),
    "/api/hooks/calls/test-times",
    { method: "POST", body, headers: { Authorization: `Bearer ${token}`, "CF-Connecting-IP": address } },
    db === undefined ? {} : { DB: db },
  );
  return { status: response.status, body: await response.json<Answer>() };
}
const told = (event: string) => logs.lines().filter((line) => line.event === event);
const GOOD = { reference: REFERENCE, pincode: SERVED };

/** How many rows each table has. */
async function counted() {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
  ).all<{ name: string }>();
  const counts = await env.DB.batch<{ rows: number }>(
    results.map(({ name }) => env.DB.prepare(`SELECT COUNT(*) AS rows FROM "${name}"`)),
  );
  return Object.fromEntries(results.map(({ name }, at) => [name, counts[at]?.results[0]?.rows]));
}

describe("who may ask", () => {
  it("is nobody where no token is set, and nobody by another, with no alert to anybody", async () => {
    expect((await asks(GOOD, { set: null })).status).toBe(404);
    expect((await asks(GOOD, { token: "another-token-of-the-test-call-of-letters" })).status).toBe(401);
    expect((await asks(GOOD, { token: "" })).status).toBe(401);
    expect(told("call_test_unauthorized")).toHaveLength(2);
    expect(alerts).toEqual([]);
    expect((await asks(GOOD)).body.answer).toBe("times");
  });

  it("is passed to Care by what cannot be read, and past so many in an hour", async () => {
    for (const body of ["", "[]", "{", '{"pincode":"122018"}', `{"reference":"${"a".repeat(20_000)}"}`])
      expect(await asks(body)).toEqual({ status: 200, body: CARE });
    await run(
      "INSERT INTO counters (scope, key, window_start, count) VALUES ('call_booking', 'all', '2026-10-05T11', 300)",
    );
    expect((await asks(GOOD)).body).toEqual(CARE);
  });
});

describe("what is answered", () => {
  it("is the free times of a call, for nobody, and nothing is written but the count", async () => {
    const theirs = await rings();
    const before = await counted();
    const { body } = await asks({ ...GOOD, reference: theirs, day: FRIDAY });
    expect(body.answer).toBe("times");
    expect(body.times?.every(({ day }) => day === FRIDAY)).toBe(true);
    expect(Object.keys(body)).toEqual(["answer", "times"]);
    expect(await counted()).toEqual({ ...before, counters: Number(before.counters) + 1 });
  });

  it("is for Care where the database fails", async () => {
    expect((await asks(GOOD, { db: heldAt("FROM serviceable_pincodes p", true).db })).body).toEqual(CARE);
    expect(told("call_test_failed")).toHaveLength(1);
  });
});

describe("what the logs say", () => {
  it("is the reference as it came, how long it took, and whose address it came from, once for each request", async () => {
    await Promise.all([asks({ ...GOOD, nth: 1 }), asks({ ...GOOD, nth: 1 })]);
    await asks(GOOD, { takes: 1801, address: "13.126.9.249" });
    const line = {
      reference: REFERENCE,
      nth: "1",
      came_to: "times",
      took_ms: 0,
      is_late: false,
      is_its_address: false,
    };
    expect(told("call_test_asked")).toMatchObject([
      line,
      line,
      { ...line, nth: null, took_ms: 1801, is_late: true, is_its_address: true },
    ]);
    expect(told("call_test_answered")).toHaveLength(3);
  });

  it("has the answer held back by its number, as a number or as text, and by nothing else", async () => {
    const began = Date.now();
    await Promise.all([asks({ ...GOOD, nth: 2 }), asks({ ...GOOD, nth: "2" })]);
    expect(Date.now() - began).toBeGreaterThanOrEqual(2990);
    expect(["1", "2", "3", "4", "5", null].map(heldFor)).toEqual([0, 3000, 6000, 12_000, 0, 0]);
    await asks({ ...GOOD, nth: "the second time" });
    expect(told("call_test_asked").at(-1)).toMatchObject({ nth: "the second" });
  });
});
