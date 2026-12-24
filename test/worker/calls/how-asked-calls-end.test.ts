// Every way a call Growth were asked about ends, rung before or never: what its step comes to, and what they hear next
// (src/domain/calls/placing-calls.ts, src/policy/flow-place.ts). The minutes are as the cron has them.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { decideAsk } from "../../../src/domain/calls/decide-ask.ts";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { moveTold } from "../../../src/domain/flows/moving.ts";
import { switchFlow } from "../../../src/domain/flows/switching.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { callLines } from "../../../src/domain/timeline/call-lines.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aConsent, aLead, aTechnician, aVisit } from "../fixtures/index.ts";
import { FIGURES } from "../flows/timed-pass.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { after, ended, FLOW, idOfCall, limits, MOBILE, PERSON, run, theStep } from "./someone-to-call.ts";
import { LINES, type Line } from "./two-providers.ts";

const DAY = 24 * 60;
const [first, , thanks, quiet, end] = FLOW.steps;
/** Thanks where they were not called, and quiet, which says we tried, for the rest. */
const asked = {
  id: "asked",
  kind: "branch",
  paths: [{ when: [{ step: "first", result: "not_called" }], next: "thanks" }],
  otherwise: "quiet",
};

let line: Line;
/** Whether anybody calls, and how many calls a day may have: as set, unless a test says otherwise. */
let calling: { readonly isOn: boolean; readonly most: typeof limits };

async function aFlow(more: object): Promise<void> {
  const at = after(-10).toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES ('ring-new', 'ring-new', 90, 1, 0, '{}', ?1, ?1)`,
    at,
  );
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition)
     VALUES ('ring-new', 1, ?1, ?1, ?2, ?3)`,
    at,
    ENGINE,
    JSON.stringify({ ...FLOW, ...more }),
  );
}

async function minute(at: number): Promise<void> {
  const [now, log] = [after(at), createLogger()];
  const pass = () => Promise.resolve(passOf({ db: env.DB, now, log, hours: 18, figures: FIGURES }));
  await moveTold({ db: env.DB, now, log }, () => Promise.resolve(FIGURES));
  await serveMadeFlows(env.DB, pass, await madeSources(env.DB));
  const by = { settings: { allowlist: [] }, requestId: "calls", limits: calling.most };
  await serveCalls(env.DB, pass, await madeSources(env.DB), {
    ...{ ...by, provider: calling.isOn ? line.provider : null },
    budget: createCallBudget(40),
  });
}

const says = async (answer: "call" | "dont_call", at: number) =>
  decideAsk(env.DB, {
    id: (await env.DB.prepare("SELECT id FROM call_asks WHERE outcome IS NULL").first<string>("id")) ?? "",
    answer,
    actor: { kind: "staff", id: "neha@example.com" },
    requestId: `says-${String(at)}`,
    now: after(at),
  });
const heard = async () =>
  (await env.DB.prepare("SELECT step, result FROM flow_steps_done WHERE kind = 'message'").all()).results;

/** Rung once with nobody taking it, then on another number, which is asked about anew. */
async function rungOnce(): Promise<void> {
  await says("call", 1);
  await minute(2);
  line.ends(`${await idOfCall()}.1`, { result: "no_answer" });
  await minute(5);
  await run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON);
  await minute(6);
}

const toldNotToCall = (at: number) =>
  run(
    `INSERT INTO current_patches (id, person_id, kind, recorded_at, calls_stopped_at) VALUES ('p', ?1, 'mono', ?2, ?2)`,
    PERSON,
    after(at).toISOString(),
  );

const wrongElsewhere = (at: number) =>
  run(
    `INSERT INTO calls (id, person_id, flow_id, flow_step, flow_version, state, tries, tries_most, result, due_at, created_at, ended_at)
     VALUES ('elsewhere', ?1, 'credits', 'first', 1, 'ended', 1, 1, 'wrong_number', ?2, ?2, ?2)`,
    PERSON,
    after(at).toISOString(),
  );

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  line = LINES[0][1]();
  calling = { isOn: true, most: limits };
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await aConsent(PERSON);
  await aLead(PERSON, { source: "form", created_at: after(-1).toISOString() });
});

/** Each way it ends, and what one rung before comes to where that is not their last try: the wait for it ran out. */
const WAYS: readonly (readonly [string, () => Promise<unknown>, "nothing_came"?])[] = [
  ["turned down", () => says("dont_call", 7)],
  ["left undecided", () => minute(26 * 60)],
  ["told not to call", () => toldNotToCall(7)],
  ["a wrong number to another flow", () => wrongElsewhere(7)],
  [
    "given a yes on a day with no call left",
    async () => {
      calling = { isOn: true, most: async () => ({ ...(await limits()), talks: 0 }) };
      await says("call", 7);
    },
    "nothing_came",
  ],
  [
    "still asked about as calling is switched off",
    () => {
      calling = { isOn: false, most: limits };
      return Promise.resolve();
    },
  ],
  [
    "told not to call in its step's last minute",
    async () => {
      await run("UPDATE flow_steps_done SET due_at = ?1 WHERE step = 'first'", after(8.5).toISOString());
      await toldNotToCall(7);
    },
  ],
];

it.each(
  WAYS.flatMap(([way, ends, ranOut = "no_answer"]) => [
    { way, ends, rung: 0, result: "not_called", hears: "thanks" },
    { way, ends, rung: 1, result: ranOut, hears: "quiet" },
  ]),
)("comes to $result where it was rung $rung times and is $way", async ({ ends, rung, result, hears }) => {
  await aFlow({ steps: [{ ...first, next: "asked" }, asked, thanks, quiet, end] });
  await minute(0);
  if (rung === 1) await rungOnce();
  await ends();
  for (const at of [8, 9, 10, 26 * 60 + 1]) await minute(at);
  expect(line.asked).toHaveLength(rung);
  expect(await theStep()).toEqual({ state: "done", result });
  expect(await heard()).toEqual([{ step: hears, result: "sent" }]);
  expect(await ended()).toBe("done");
});

/** Their run is over, with the ask, and they hear nothing more of it. */
async function endsUnheard({ rung, result }: { readonly rung: number; readonly result: string }): Promise<void> {
  for (const at of [8, 9, 10, 26 * 60 + 1]) await minute(at);
  expect(line.asked).toHaveLength(rung);
  expect(await theStep()).toEqual({ state: "done", result });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM call_asks WHERE outcome IS NULL").first("n")).toBe(0);
  expect(await heard()).toEqual([]);
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(0);
}

const RUNG = [
  { rung: 0, result: "not_called" },
  { rung: 1, result: "no_answer" },
] as const;

it.each(RUNG)("comes to $result where it was rung $rung times and everyone in the flow is stopped", async (then) => {
  await aFlow({ steps: [{ ...first, next: "asked" }, asked, thanks, quiet, end] });
  await minute(0);
  if (then.rung === 1) await rungOnce();
  const by = { actor: { kind: "staff", id: "ravi" }, requestId: "off", now: after(7) } as const;
  const off = { id: "ring-new", on: false, stop_them: true, others: {} };
  expect(await switchFlow(env.DB, { ...off, ...by }, createLogger())).toEqual({ kind: "done" });
  await endsUnheard(then);
});

it.each(RUNG)("comes to $result where it was rung $rung times and the visit is called off", async (then) => {
  const ahead = { id: "day_before", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "first" };
  const falls = [{ id: "off", happens: "visit_called_off", next: "end" }];
  const starts = [{ event: "visit_booked", often: "once_a_person" }];
  await aFlow({ starts, falls, steps: [ahead, { ...first, next: "asked" }, asked, thanks, quiet, end] });
  await aTechnician({ id: "t1" });
  const visit = { id: "visit-1", person_id: PERSON, type: "service", status: "scheduled" } as const;
  const [start, seen] = [after(DAY + 210).toISOString(), after(-1).toISOString()];
  await aVisit({ ...visit, window_start: start, technician_id: "t1", first_seen_at: seen });
  await minute(0);
  if (then.rung === 1) await rungOnce();
  await run("UPDATE appointments SET status = 'cancelled'");
  await endsUnheard(then);
});

it("is asked about anew where the visit is moved, and comes to not called", async () => {
  const ahead = { id: "day_before", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "first" };
  await aFlow({
    starts: [{ event: "visit_booked", often: "once_a_person" }],
    steps: [ahead, { ...first, next: "asked" }, asked, thanks, quiet, end],
  });
  await aTechnician({ id: "t1" });
  const visit = { id: "visit-1", person_id: PERSON, type: "service", status: "scheduled" } as const;
  const starts = { window_start: after(DAY + 210).toISOString(), first_seen_at: after(-1).toISOString() };
  await aVisit({ ...visit, ...starts, technician_id: "t1" });
  await minute(0);
  await run("UPDATE appointments SET window_start = ?1", after(3 * DAY + 210).toISOString());
  for (const at of [1, 2]) await minute(at);
  const asks = async () => (await env.DB.prepare("SELECT outcome FROM call_asks ORDER BY asked_at").all()).results;
  expect(await asks()).toEqual([{ outcome: "let_go" }]);
  expect(await heard()).toEqual([]);
  await minute(2 * DAY);
  expect(await asks()).toEqual([{ outcome: "let_go" }, { outcome: null }]);
  await says("dont_call", 2 * DAY + 1);
  await minute(2 * DAY + 2);
  expect(line.asked).toEqual([]);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  expect(await heard()).toEqual([{ step: "thanks", result: "sent" }]);
});

it("is asked about anew where the visit is moved once its check has ended their run", async () => {
  const ahead = { id: "day_before", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "first" };
  const spoke = { ...asked, paths: [{ when: [{ step: "first", result: "done" }], next: "thanks" }] };
  await aFlow({
    starts: [{ event: "visit_booked", often: "once_a_person" }],
    steps: [ahead, { ...first, next: "asked" }, spoke, thanks, quiet, end],
  });
  await aTechnician({ id: "t1" });
  const visit = { id: "visit-1", person_id: PERSON, type: "service", status: "scheduled" } as const;
  const starts = { window_start: after(DAY + 210).toISOString(), first_seen_at: after(-1).toISOString() };
  await aVisit({ ...visit, ...starts, technician_id: "t1" });
  for (const at of [0, DAY + 1, DAY + 2]) await minute(at);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(0);
  await run("UPDATE appointments SET window_start = ?1", after(5 * DAY + 210).toISOString());
  for (const at of [DAY + 3, DAY + 4, 4 * DAY]) await minute(at);
  const { results } = await env.DB.prepare("SELECT outcome FROM call_asks ORDER BY asked_at").all();
  expect(results).toEqual([{ outcome: "passed" }, { outcome: null }]);
  expect(await heard()).toEqual([]);
  expect(line.asked).toEqual([]);
});

it("tells of the try that rang, and when, where the provider refuses the next", async () => {
  await aFlow({ steps: [{ ...first, next: "asked" }, asked, thanks, quiet, end] });
  await minute(0);
  await says("call", 1);
  await minute(2);
  line.ends(`${await idOfCall()}.1`, { result: "voicemail", seconds: 20, note: "Reached a voicemail" });
  await minute(5);
  const told = { at: after(5).toISOString(), result: "voicemail", seconds: 20, text: "Reached a voicemail" };
  line.answers = "refused";
  await minute(126);
  expect(await env.DB.prepare("SELECT state, tries FROM calls").first()).toEqual({ state: "ended", tries: 2 });
  expect(await callLines(env.DB, PERSON)).toMatchObject([told]);
  await minute(127);
  expect(await theStep()).toEqual({ state: "done", result: "voicemail" });
});

it("hears nothing that says we rang where a reply takes them straight to the call's own check", async () => {
  const falls = [{ id: "reply", happens: "replied", next: "asked" }];
  await aFlow({ falls, steps: [{ ...first, next: "asked" }, asked, thanks, quiet, end] });
  await minute(0);
  await fileInbound(env.DB, { mobileE164: MOBILE, text: "Hi", providerMessageId: null, at: after(1) });
  for (const at of [2, 3, 4, 5]) await minute(at);
  expect(line.asked).toEqual([]);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  expect(await heard()).toEqual([{ step: "thanks", result: "sent" }]);
  expect(await ended()).toBe("done");
});

it.each([
  ["turned down on their next number", () => says("dont_call", 7), 1],
  ["refused each time it is tried", () => minute(125), 2],
])("comes to not called where the provider refused it and it is %s", async (_, ends, tries) => {
  await aFlow({ steps: [{ ...first, next: "asked" }, asked, thanks, quiet, end] });
  line.answers = "refused";
  await minute(0);
  await says("call", 1);
  await minute(2);
  expect(await env.DB.prepare("SELECT state, result FROM calls").first()).toEqual({ state: "due", result: null });
  if (tries === 1) {
    await run("UPDATE people SET mobile_e164 = '+919810000063' WHERE id = ?1", PERSON);
    await minute(6);
  }
  await ends();
  for (const at of [126, 127]) await minute(at);
  expect(line.asked).toHaveLength(tries);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  expect(await heard()).toEqual([{ step: "thanks", result: "sent" }]);
});

const byTheDay = (id: string, after_: string | object) => ({
  id,
  kind: "wait",
  until: { after: after_, by: { days: 1 } },
  next: "own",
});

it.each([
  ["a day after they came", [{ ...first, next: "day" }, byTheDay("day", "trigger")]],
  [
    "a day after a message that is off",
    [
      { ...first, next: "unsent" },
      { ...thanks, id: "unsent", off: true, next: "day" },
      byTheDay("day", { step: "unsent" }),
    ],
  ],
])("has a message on a way that asks nothing of the call, %s", async (_, before) => {
  const own = {
    id: "own",
    kind: "branch",
    paths: [{ when: [{ fact: "own_patch" }], next: "asked" }],
    otherwise: "quiet",
  };
  await aFlow({ steps: [...before, own, asked, thanks, quiet, end] });
  await minute(0);
  await says("dont_call", 1);
  for (const at of [2, 3, DAY + 1, DAY + 5, 2 * DAY]) await minute(at);
  expect(line.asked).toEqual([]);
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  const sent = (await heard()).filter(({ result }) => result === "sent");
  expect(sent).toEqual([{ step: "quiet", result: "sent" }]);
  expect(await ended()).toBe("done");
});

it("goes on by the path a reply takes them to, and has the message both ways come to", async () => {
  const pause = { id: "pause", kind: "wait", until: { after: "trigger", by: { days: 2 } }, next: "quiet" };
  const falls = [{ id: "reply", happens: "replied", next: "pause" }];
  await aFlow({ falls, steps: [{ ...first, next: "quiet" }, pause, quiet, end] });
  await minute(0);
  await fileInbound(env.DB, { mobileE164: MOBILE, text: "Hi", providerMessageId: null, at: after(1) });
  for (const at of [2, 3]) await minute(at);
  expect(await env.DB.prepare("SELECT step FROM flow_runs").first("step")).toBe("pause");
  expect(await theStep()).toEqual({ state: "done", result: "not_called" });
  for (const at of [2 * DAY, 2 * DAY + 1]) await minute(at);
  expect(line.asked).toEqual([]);
  expect(await heard()).toEqual([{ step: "quiet", result: "sent" }]);
  expect(await ended()).toBe("done");
});
