// Two flows with one start, over the console's API, through every order of switching and publishing them, one always
// taking over from the other: whoever comes about after each is in one flow alone (docs/decisions/0444, point 9).
// Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO } from "../../../src/domain/flows/after-visit.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { aConsent, aLead, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { FIGURES, passOf as serve } from "./timed-pass.ts";

let ops: App;
let now = NOW;
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

const STEPS = [
  { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "end" },
  { id: "end", kind: "end", outcome: "done" },
];
const defined = (event: string) => ({
  ...{ starts: [{ event, often: "every_time" }], only_for: [], leaves: [], steps: STEPS, falls: [] },
});

/** What is done to a flow: `turn` switches it the other way, `start` publishes it with its start taken away or put back. */
type Act = readonly ["turn" | "start", string];

interface Shown {
  readonly on: boolean;
  readonly version: number | null;
  readonly mark: string;
}
const read = async (id: string) => (await (await request(ops, `/api/flows/${id}`)).json<{ flow: Shown }>()).flow;

/** Asked, and asked again with every flow it shares a start with switched off, as ops would answer. */
async function takingOver(path: string, body: () => Promise<object>): Promise<void> {
  const first = await post(ops, path, await body());
  if (first.status === 200) return;
  const { error } = await first.json<{ error: { code: string; fields: string[] } }>();
  expect(error.code).toBe("shares_start");
  const others = Object.fromEntries(error.fields.map((id) => [id, "off"]));
  expect((await post(ops, path, { ...(await body()), others })).status).toBe(200);
}

/** The flows as they stand: which have the start in the version in force, and since when. */
let withStart: Record<string, boolean>;

async function act([what, id]: Act, event: string): Promise<void> {
  if (what === "turn") {
    const { on } = await read(id);
    return takingOver(`/api/flows/${id}/switch`, () => Promise.resolve({ on: !on, stop_them: false }));
  }
  withStart[id] = withStart[id] !== true;
  const definition = defined(withStart[id] ? event : "no_show_ruled");
  const based = async () => ({ based_on: (await read(id)).mark });
  expect((await post(ops, `/api/flows/${id}/draft`, { ...(await based()), definition })).status).toBe(200);
  return takingOver(`/api/flows/${id}/publish`, based);
}

async function made(id: string, event: string): Promise<void> {
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at) VALUES (?1, ?1, 90, 0, 0, '{}', ?2)`,
    id,
    later(-600).toISOString(),
  );
  const definition = JSON.stringify(defined(event));
  await run("INSERT INTO flow_versions (flow_id, version, definition) VALUES (?1, 1, ?2)", id, definition);
  withStart[id] = true;
  await takingOver(`/api/flows/${id}/publish`, async () => ({ based_on: (await read(id)).mark }));
}

const looks = async (at: Date) => {
  const pass = passOf({ db: env.DB, now: at, log: createLogger(), hours: 18, figures: FIGURES });
  return serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
};

/** Every order of three of them, by its words. */
const orders = (acts: readonly Act[]): [string, Act[]][] =>
  acts.flatMap((a) =>
    acts.flatMap((b) =>
      acts.map((c): [string, Act[]] => [[a, b, c].map((each) => each.join(" ")).join(", "), [a, b, c]]),
    ),
  );

/**
 * Walks an order, somebody coming about after each step, and a look only after some, so that a switch finds people no
 * pass has entered. Answers whom each flow took, beside whom it should have.
 */
async function walked(
  order: readonly Act[],
  {
    event,
    flows,
    comes,
  }: { event: string; flows: readonly string[]; comes: (who: string, at: Date) => Promise<unknown> },
) {
  const due = new Map<string, string>();
  /** Who came while no flow had them: the next to go on that had the start as they came takes them. */
  let waiting: { who: string; had: string[] }[] = [];
  const onNow = async () => {
    const on: string[] = [];
    for (const id of flows) if ((await read(id)).on) on.push(id);
    return on;
  };
  for (const [step, each] of [null, ...order].entries()) {
    now = later(step * 10 + 5);
    const were = await onNow();
    if (each !== null) await act(each, event);
    const on = await onNow();
    for (const id of on.filter((flow) => !were.includes(flow))) {
      for (const { who, had } of waiting) if (had.includes(id)) due.set(who, id);
      waiting = waiting.filter(({ had }) => !had.includes(id));
    }
    const who = `${String(step + 1).repeat(8)}-1111-4111-8111-111111111111`;
    await aPerson({ id: who });
    await aConsent(who);
    await comes(who, later(step * 10 + 7));
    const had = flows.filter((id) => withStart[id] === true);
    const taker = on.find((id) => had.includes(id));
    if (taker === undefined) waiting.push({ who, had });
    else due.set(who, taker);
    if (step % 2 === 1) await looks(later(step * 10 + 8));
  }
  await looks(later(45));
  await serve([AFTER_DEMO, EVENING_BEFORE], later(8 * 60));
  const { results } = await env.DB.prepare(
    `SELECT person_id AS who, flow_id AS flow FROM flow_runs WHERE flow_id IN (SELECT value FROM json_each(?1))
     ORDER BY person_id, flow_id`,
  )
    .bind(JSON.stringify(flows))
    .all<{ who: string; flow: string }>();
  return {
    took: results.map(({ who, flow }) => [who.slice(0, 1), flow]),
    due: [...due].map(([who, flow]) => [who.slice(0, 1), flow]).toSorted(),
  };
}

beforeEach(async () => {
  captureLogs();
  now = NOW;
  withStart = {};
  await markDatabase();
  ops = appFor("local", { ...fakeDependencies(), now: () => now }, {}, "ops");
});

describe("two flows with one start, whatever is done to them, have each person in one alone", () => {
  it.each(
    orders([
      ["turn", "one"],
      ["turn", "two"],
      ["start", "one"],
      ["start", "two"],
    ]),
  )("both made by ops: %s", async (_, order) => {
    await made("one", "number_left");
    now = later(1);
    await made("two", "number_left");
    const comes = (who: string, at: Date) => aLead(who, { source: "form", created_at: at.toISOString() });
    const { took, due } = await walked(order, { event: "number_left", flows: ["one", "two"], comes });
    expect(took).toEqual(due);
  });

  it.each(
    orders([
      ["turn", "after"],
      ["turn", "two"],
      ["start", "two"],
    ]),
  )("one brought by a release: %s", async (_, order) => {
    await aTechnician({ id: "t1" });
    await run("UPDATE flows SET begins_at = ?1 WHERE id = 'after'", later(-600).toISOString());
    withStart = { after: true };
    now = later(1);
    await made("two", "demo_done");
    const comes = (who: string, at: Date) =>
      aVisit({
        ...{ person_id: who, type: "consultation", status: "completed", technician_id: "t1" },
        ...{ window_start: later(-120).toISOString(), synced_at: at.toISOString() },
      });
    const { took, due } = await walked(order, { event: "demo_done", flows: ["after", "two"], comes });
    expect(took).toEqual(due);
  });

  it.each(
    orders([
      ["turn", "day"],
      ["turn", "two"],
      ["start", "two"],
    ]),
  )("one of them the Visit day, a visit moved: %s", async (_, order) => {
    await aTechnician({ id: "t1" });
    await run("UPDATE flows SET begins_at = ?1 WHERE id = 'day'", later(-600).toISOString());
    withStart = { day: true };
    now = later(1);
    await made("two", "visit_moved");
    // Tomorrow afternoon, and an hour later once it is moved.
    const [was_start, now_start] = [later(27 * 60).toISOString(), later(28 * 60).toISOString()];
    const comes = async (who: string, at: Date) => {
      const first_seen_at = later(-300).toISOString();
      const visit = { id: `v-${who}`, person_id: who, technician_id: "t1", window_start: was_start, first_seen_at };
      await aVisit(visit);
      const moved = { kind: "moved", notice: "free", was_start, now_start, created_at: at.toISOString() } as const;
      await writeRow("visit_changes", { id: `c-${who}`, appointment_id: visit.id, person_id: who, ...moved }, {});
      await run("UPDATE appointments SET window_start = ?1 WHERE id = ?2", now_start, visit.id);
    };
    const { took, due } = await walked(order, { event: "visit_moved", flows: ["day", "two"], comes });
    expect(took).toEqual(due);
  });
});
