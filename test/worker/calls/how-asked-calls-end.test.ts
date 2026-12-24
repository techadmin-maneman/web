// Every way a call Growth were asked about ends, rung before or never: what its step comes to, and what they hear next
// (src/domain/calls/placing-calls.ts, src/policy/flow-place.ts). The minutes are as the cron has them.

import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { decideAsk } from "../../../src/domain/calls/decide-ask.ts";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { moveTold } from "../../../src/domain/flows/moving.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { aConsent, aLead } from "../fixtures/index.ts";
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
  const calling = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits };
  await serveCalls(env.DB, pass, await madeSources(env.DB), { ...calling, budget: createCallBudget(40) });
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

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  line = LINES[0][1]();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await aConsent(PERSON);
  await aLead(PERSON, { source: "form", created_at: after(-1).toISOString() });
});

const WAYS: readonly (readonly [string, () => Promise<unknown>])[] = [
  ["turned down", () => says("dont_call", 7)],
  ["left undecided", () => minute(26 * 60)],
  ["told not to call", () => toldNotToCall(7)],
  [
    "told not to call in its step's last minute",
    async () => {
      await run("UPDATE flow_steps_done SET due_at = ?1 WHERE step = 'first'", after(8.5).toISOString());
      await toldNotToCall(7);
    },
  ],
];

it.each(
  WAYS.flatMap(([way, ends]) => [
    { way, ends, rung: 0, result: "not_called", hears: "thanks" },
    { way, ends, rung: 1, result: "no_answer", hears: "quiet" },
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
