// Two flows with one start, over the console's API, walked through every order of switching and publishing them, one always
// taking over from the other (docs/decisions/0445, point 9). Everyone is made up.

import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import type { App } from "../../../src/http/context.ts";
import { createLogger } from "../../../src/log.ts";
import { aConsent, aPerson } from "../fixtures/index.ts";
import { appFor, captureLogs, fakeDependencies, markDatabase, NOW, request } from "../helpers.ts";
import { post } from "../ops/staff-fixtures.ts";
import { FIGURES } from "./timed-pass.ts";

export type Often = "every_time" | "once_a_subject";

let ops: App;
let now = NOW;
/** Which flows have the start in the version in force. */
let withStart: Record<string, boolean>;

export const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
export const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

/** What starts a flow while it has not the start both may have: nobody here comes by it. */
const ANOTHER = "no_show_ruled";
/** A flow a visit moved starts reminds of the visit, so that it follows one moved again. */
const VISITS = ["visit_moved", ANOTHER];
const REMINDS = [
  { id: "day", kind: "wait", until: { before: "visit", by: { days: 1 }, at: "18:00" }, next: "remind" },
  { id: "remind", kind: "message", template: "visit_reminder_v1", goes: "any_time", late: "any", next: "end" },
];
/** Any other holds a message, as one without is not published; it is switched off, so that nobody is sent it. */
const SAYS_NOTHING = [
  { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "say" },
  {
    ...{ id: "say", kind: "message", template: "fit_nudge_v1", off: true },
    ...{ goes: "from_reminder_hour", late: "any", next: "end" },
  },
];
const defined = (event: string, often: Often) => ({
  ...{ starts: [{ event, often }], only_for: [], leaves: [], falls: [] },
  steps: [...(VISITS.includes(event) ? REMINDS : SAYS_NOTHING), { id: "end", kind: "end", outcome: "done" }],
});

/** What is done to a flow: `turn` switches it the other way, `start` publishes it with its start taken away or put back. */
export type Act = readonly ["turn" | "start", string];

/** Every order of so many of them, three where nothing is said, by its words. */
export function orders(acts: readonly Act[], many = 3): [string, Act[]][] {
  let found: Act[][] = [[]];
  for (let at = 0; at < many; at += 1) found = found.flatMap((order) => acts.map((each) => [...order, each]));
  return found.map((order) => [order.map((each) => each.join(" ")).join(", "), order]);
}

export async function begin(): Promise<void> {
  captureLogs();
  now = NOW;
  withStart = {};
  await markDatabase();
  ops = appFor("local", { ...fakeDependencies(), now: () => now }, {}, "ops");
  for (const step of WALKED) {
    await aPerson({ id: personAt(step) });
    await aConsent(personAt(step));
  }
}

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
  expect(error.code, JSON.stringify(error)).toBe("shares_start");
  const others = Object.fromEntries(error.fields.map((id) => [id, "off"]));
  expect((await post(ops, path, { ...(await body()), others })).status).toBe(200);
}

async function act([what, id]: Act, event: string, often: Often): Promise<void> {
  if (what === "turn") {
    const { on } = await read(id);
    return takingOver(`/api/flows/${id}/switch`, () => Promise.resolve({ on: !on, stop_them: false }));
  }
  withStart[id] = withStart[id] !== true;
  const definition = defined(withStart[id] ? event : ANOTHER, often);
  const based = async () => ({ based_on: (await read(id)).mark });
  expect((await post(ops, `/api/flows/${id}/draft`, { ...(await based()), definition })).status).toBe(200);
  return takingOver(`/api/flows/${id}/publish`, based);
}

/** A flow ops made, first published a minute in, with the start or, where `has` is false, with another. */
export async function made(
  id: string,
  event: string,
  { often = "every_time", has = true }: { readonly often?: Often; readonly has?: boolean } = {},
): Promise<void> {
  now = later(1);
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, made_at) VALUES (?1, ?1, 90, 0, 0, '{}', ?2)`,
    id,
    later(-600).toISOString(),
  );
  const definition = JSON.stringify(defined(has ? event : ANOTHER, often));
  await run("INSERT INTO flow_versions (flow_id, version, definition) VALUES (?1, 1, ?2)", id, definition);
  withStart[id] = has;
  await takingOver(`/api/flows/${id}/publish`, async () => ({ based_on: (await read(id)).mark }));
}

/** One a release brought, on since long before. */
export async function brought(id: string): Promise<void> {
  await run("UPDATE flows SET begins_at = ?1 WHERE id = ?2", later(-60 * 24 * 60).toISOString(), id);
  withStart[id] = true;
}

export const looks = async (at: Date, figures = FIGURES) => {
  const pass = passOf({ db: env.DB, now: at, log: createLogger(), hours: 18, figures });
  return serveMadeFlows(env.DB, () => Promise.resolve(pass), await madeSources(env.DB));
};

/** The flow that is on and has the start, if one is. */
export async function takerNow(flows: readonly string[]): Promise<string | null> {
  for (const id of flows) if (withStart[id] === true && (await read(id)).on) return id;
  return null;
}

/** The steps of an order: one before it, then its own, three at the most. */
export const WALKED = [0, 1, 2, 3] as const;
/** Who comes about at a step. */
export const personAt = (step: number) => `${String(step + 1).repeat(8)}-1111-4111-8111-111111111111`;

interface Walk {
  readonly event: string;
  readonly often?: Often;
  readonly flows: readonly string[];
  /** Minutes from one step to the next. */
  readonly apart?: number;
  /** Someone comes about, `step` steps in; `before` and `after` are who had the start as the step began and ended. */
  readonly comes: (who: string, step: number, takers: Record<"before" | "after", string | null>) => Promise<unknown>;
  /** Looks, after every other step alone, so that a switch finds people no pass has entered. */
  readonly look: (step: number) => Promise<unknown>;
}

/** Walks an order, somebody coming about after each step, and answers which flow each should be in. */
export async function walked(order: readonly Act[], walk: Walk): Promise<Map<string, string>> {
  const { event, often = "every_time", flows, apart = 10, comes, look } = walk;
  const due = new Map<string, string>();
  /** Who came while no flow had them: the next to go on that had the start as they came takes them. */
  let waiting: { who: string; had: string[] }[] = [];
  const onNow = async () => {
    const on: string[] = [];
    for (const id of flows) if ((await read(id)).on) on.push(id);
    return on;
  };
  for (const [step, each] of [null, ...order].entries()) {
    now = later(step * apart + 5);
    const [were, before] = [await onNow(), await takerNow(flows)];
    if (each !== null) await act(each, event, often);
    const wentOn = (await onNow()).filter((flow) => !were.includes(flow));
    for (const id of wentOn) {
      for (const { who, had } of waiting) if (had.includes(id)) due.set(who, id);
      waiting = waiting.filter(({ had }) => !had.includes(id));
    }
    const who = personAt(step);
    const after = await takerNow(flows);
    await comes(who, step, { before, after });
    if (after === null) waiting.push({ who, had: flows.filter((id) => withStart[id] === true) });
    else due.set(who, after);
    if (step % 2 === 1) await look(step);
  }
  return due;
}

const inOrder = (pairs: Iterable<readonly [string, string]>) =>
  [...pairs].map(([who, flow]) => `${who.slice(0, 1)}: ${flow}`).toSorted();

/** Whom each flow has, but for runs another took the place of, or that ended as what they were for went. */
export async function taken(flows: readonly string[]): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT person_id AS who, flow_id AS flow FROM flow_runs
     WHERE flow_id IN (SELECT value FROM json_each(?1)) AND COALESCE(outcome, 'done') NOT IN ('superseded', 'left')`,
  )
    .bind(JSON.stringify(flows))
    .all<{ who: string; flow: string }>();
  return inOrder(results.map(({ who, flow }) => [who, flow] as const));
}

export const listed = (due: ReadonlyMap<string, string>): string[] => inOrder(due);
