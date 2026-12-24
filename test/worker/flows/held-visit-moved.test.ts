// A visit the Visit day holds as it goes off, then moved: it is reminded of on the evening before the day it comes to stand
// on, by the Visit day, or by the flow of ops' own that takes the move (docs/decisions/0445, point 9). NOW is Monday
// 21 September 2026, 12 noon in India. Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { switchFlow } from "../../../src/domain/flows/switching.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { indiaDate } from "../../../src/lib/india-time.ts";
import { createLogger } from "../../../src/log.ts";
import { aConsent, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { minute, passOf as serve } from "./timed-pass.ts";
import { begin, brought, later, looks, personAt, run } from "./two-flows.ts";

const WHO = personAt(0);
const HOUR = 60;
const DAY = 24 * HOUR;
/** It starts at first at 2 pm two days on, the 23rd, and the flow goes off at 1 pm today. */
const FIRST = 2 * DAY + 2 * HOUR;
const OFF = HOUR;

/** A move: how many days later it then is, by the first time, and at what minute it is moved. */
type Move = readonly [days: number, at: number];

async function moved(days: number, at: number): Promise<void> {
  const now_start = later(FIRST + days * DAY).toISOString();
  const change = { kind: "moved", notice: "free", now_start, created_at: later(at).toISOString() } as const;
  const about = { id: `c-${String(at)}`, appointment_id: "v", person_id: WHO };
  const was = await env.DB.prepare("SELECT window_start AS at FROM appointments WHERE id = 'v'").first<{
    at: string;
  }>();
  await writeRow("visit_changes", { ...about, ...change, was_start: was?.at ?? "" }, {});
  await run("UPDATE appointments SET window_start = ?1 WHERE id = 'v'", now_start);
}

const switchedOff = (stop_them = false) => {
  const by = { actor: { kind: "staff" as const, id: "growth@maneman.in" }, requestId: "off", now: later(OFF) };
  return switchFlow(env.DB, { id: "day", on: false, stop_them, others: {}, ...by }, createLogger());
};

/** A flow of ops' own, on beside it, that reminds of the visits it has. */
async function ownFlow(starts: readonly string[], only_for: readonly string[] = []): Promise<void> {
  const at = later(OFF).toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at, begins_at)
     VALUES ('two', 'two', 90, 1, 0, '{}', ?1, ?1)`,
    at,
  );
  const steps = [
    { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "tell" },
    {
      id: "tell",
      kind: "message",
      template: "visit_reminder_v1",
      goes: "from_reminder_hour",
      late: "any",
      next: "end",
    },
    { id: "end", kind: "end", outcome: "done" },
  ];
  const definition = {
    ...{ starts: starts.map((event) => ({ event, often: "anew" })), only_for, leaves: [], falls: [], steps },
  };
  await run(
    "INSERT INTO flow_versions (flow_id, version, definition, live_at) VALUES ('two', 1, ?1, ?2)",
    JSON.stringify(definition),
    at,
  );
}

/** Each job looks every three hours, some minutes past, as the visit is moved: which flow reminded, and on what day. */
async function reminded(moves: readonly Move[], days: number): Promise<string[]> {
  const left = [...moves];
  for (let at = 3 * HOUR; at <= FIRST + days * DAY; at += 3 * HOUR) {
    const next = left[0];
    if (next !== undefined && next[1] <= at) {
      left.shift();
      await moved(...next);
    }
    const now = later(at + 1);
    await minute(now);
    await looks(now);
    await serve([TWO_HOURS_BEFORE], now);
    await serve([EVENING_BEFORE], now);
    await run(
      "UPDATE outbound_messages SET state = 'sent', sent_at = ?1, delivered_at = ?1 WHERE state = 'queued'",
      now.toISOString(),
    );
  }
  const { results } = await env.DB.prepare(
    `SELECT r.flow_id AS flow, m.created_at AS at FROM outbound_messages m JOIN flow_runs r ON r.id = m.flow_run_id
     WHERE m.kind = 'visit_reminder' ORDER BY m.created_at`,
  ).all<{ flow: string; at: string }>();
  return results.map(({ flow, at }) => `${flow} ${indiaDate(new Date(at))}`);
}

beforeEach(async () => {
  await begin();
  await aConsent(WHO);
  await aTechnician({ id: "t1" });
  await brought("day");
  await aVisit({
    ...{ id: "v", person_id: WHO, technician_id: "t1", type: "service" },
    ...{ window_start: later(FIRST).toISOString(), first_seen_at: later(-DAY).toISOString() },
  });
});

const MOVES: readonly (readonly [string, readonly Move[], number, string])[] = [
  ["to the day after", [[1, 3 * HOUR]], 1, "2026-09-23"],
  ["to three days later", [[3, 3 * HOUR]], 3, "2026-09-25"],
  ["to a day sooner", [[-1, 3 * HOUR]], -1, "2026-09-21"],
  [
    "twice, the second time once its first day has gone",
    [
      [3, 3 * HOUR],
      [5, 3 * DAY],
    ],
    5,
    "2026-09-27",
  ],
  [
    "and back to where it stood",
    [
      [3, 3 * HOUR],
      [0, 6 * HOUR],
    ],
    0,
    "2026-09-22",
  ],
];

describe("a visit the Visit day holds as it goes off", () => {
  it.each(MOVES)("is reminded of by it alone once moved %s", async (_, moves, days, evening) => {
    expect(await switchedOff()).toEqual({ kind: "done" });
    expect(await reminded(moves, days)).toEqual([`day ${evening}`]);
  });

  // A demo is held until two hours before it; any other visit is let go once it is reminded of.
  it.each([
    ["a demo", "consultation", ["day 2026-09-22", "day 2026-09-25"]],
    ["a service", "service", ["day 2026-09-22"]],
  ] as const)("is reminded of again only while it is held, moved that morning: %s", async (_, type, evenings) => {
    await run("UPDATE appointments SET type = ?1", type);
    expect(await switchedOff()).toEqual({ kind: "done" });
    expect(await reminded([[3, 2 * DAY - 3 * HOUR]], 3)).toEqual(evenings);
  });

  it.each([
    ["starts by visits booked alone", ["visit_booked"], [], "day"],
    ["starts by a visit moved, but is not for them", ["visit_moved"], ["fitted"], "day"],
    ["takes the move", ["visit_moved"], [], "two"],
  ] as const)("is reminded of once beside a flow that %s", async (_, starts, only_for, by) => {
    expect(await switchedOff()).toEqual({ kind: "done" });
    await ownFlow(starts, only_for);
    expect(await reminded([[3, 3 * HOUR]], 3)).toEqual([`${by} 2026-09-25`]);
  });

  it("is reminded of by nobody where whoever it held was stopped", async () => {
    expect(await switchedOff(true)).toEqual({ kind: "done" });
    expect(await reminded([[3, 3 * HOUR]], 3)).toEqual([]);
  });
});
