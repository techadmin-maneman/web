// A whole pass of the engine (src/domain/flows/pass.ts), over a flow with a kind of step no release has: a pigeon, which
// is sent and answers late, twice, out of order or never. No table and nothing of the engine knows of it.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  goOn,
  letGo,
  resultCame,
  serve,
  type FlowToRun,
  type Pass,
  type Source,
} from "../../../src/domain/flows/pass.ts";
import { messageStep, type StepKind } from "../../../src/domain/flows/step-kinds.ts";
import { createLogger } from "../../../src/log.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { aConsent, aPerson, aTechnician, aVisit } from "../fixtures/index.ts";
import { markDatabase, NOW } from "../basics.ts";

const HOUR = 3_600_000;
const START = new Date(NOW.getTime() - 4 * HOUR);
const later = (hours: number): Date => new Date(NOW.getTime() + hours * HOUR);
const idOf = (n: number): string => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

const says = (id: string, template: string) =>
  ({ id, kind: "message", template, goes: "from_reminder_hour", late: { days: 3 }, next: "end" }) as const;
const PIGEONS: FlowToRun = {
  id: "pigeons",
  version: 1,
  versions: new Map([
    [
      1,
      {
        leaves: [],
        steps: [
          { id: "few_hours", kind: "wait", until: { after: "visit", by: { hours: 3 } }, next: "pigeon" },
          {
            id: "pigeon",
            kind: "pigeon",
            late: { hours: 45 },
            longest: { hours: 6 },
            if_none: "no_word",
            next: "said",
          },
          {
            id: "said",
            kind: "branch",
            paths: [{ when: [{ step: "pigeon", result: "yes" }], next: "glad" }],
            otherwise: "end",
          },
          says("glad", "first_check_in_v1"),
          says("no_word", "second_check_in_v3"),
          { id: "end", kind: "end", outcome: "done" },
        ],
      },
    ],
  ]),
};
const SOURCE: Source = {
  flow: "pigeons",
  waits: ["few_hours"],
  starts: () => ({
    sql: `SELECT a.person_id, 'appointment' AS subject_kind, a.id AS subject_id, 'service_done' AS event,
      a.window_start AS counted_from, a.window_start AS moment_at, a.synced_at AS came_at FROM appointments a WHERE a.status = ?5`,
    values: ["completed"],
  }),
  reads: () => ({
    joins: "JOIN appointments a ON a.id = r.subject_id",
    stands: "a.window_start = r.counted_from",
    city: "a.service_city",
    moment: { name: "visit" },
    facts: {},
  }),
  gone: "ever",
  closesBefore: () => null,
};

let flown: { runId: string; step: string }[] = [];
const pigeon: StepKind = {
  ask: (_, reach) => (reach.askedNot || reach.saidNoToVisits ? "not" : "goes"),
  start: (_, answer) => (answer === "goes" ? "waits" : { result: "not_sent", message: null }),
  begun: ({ runId, step }) => {
    flown.push({ runId, step });
    return Promise.resolve();
  },
};
const passAt = (now: Date, hour = 0): Pass => ({
  db: env.DB,
  now,
  log: createLogger(),
  hours: hour,
  valueOf: () => null,
  promotionTimes: PROMOTION_TIMES,
  kinds: { message: messageStep(env.DB, { awaiting: new Set() }), pigeon },
});
const send = (now = NOW, hour = 0) => serve(passAt(now, hour), PIGEONS, SOURCE);
const answer = (result: string, now: Date, hour = 0) =>
  resultCame(passAt(now, hour), PIGEONS, [SOURCE], { runId: flown[0]?.runId ?? "", step: "pigeon", result });

const kinds = async () =>
  (
    await env.DB.prepare("SELECT kind FROM outbound_messages ORDER BY created_at, id").all<{ kind: string }>()
  ).results.map(({ kind }) => kind);
const outcomes = async () =>
  (await env.DB.prepare("SELECT step, outcome FROM flow_runs ORDER BY id").all<{ step: string; outcome: string }>())
    .results;

async function aClient(n: number, agreed = true): Promise<void> {
  await aPerson({ id: idOf(n) });
  await aVisit({
    person_id: idOf(n),
    type: "service",
    status: "completed",
    window_start: new Date(START.getTime() + n * 1000).toISOString(),
    technician_id: "t1",
  });
  await aConsent(idOf(n), { granted: agreed ? 1 : 0, created_at: START.toISOString() });
}

beforeEach(async () => {
  flown = [];
  await markDatabase();
  await aTechnician({ id: "t1" });
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at) VALUES ('pigeons', 'Pigeons', 99, 1, 0, '{}', '2000-01-01T00:00:00.000Z')",
    ),
    env.DB.prepare(
      "INSERT INTO flow_versions (flow_id, version, definition, published_at) VALUES ('pigeons', 1, '{}', '2026-01-01T00:00:00.000Z')",
    ),
  ]);
});

describe("a step that waits, of a kind the engine does not know", () => {
  it("is begun once, by two passes at once too, and what follows its answer goes as it comes", async () => {
    await aClient(1);
    await Promise.all([send(), send()]);
    await send(later(1));
    expect(flown).toHaveLength(1);
    expect(await outcomes()).toEqual([{ step: "few_hours", outcome: null }]);
    expect(await answer("yes", later(1))).toHaveLength(1);
    expect(await answer("yes", later(1))).toEqual([]);
    expect(await answer("no", later(2))).toEqual([]);
    expect(await kinds()).toEqual(["first_check_in"]);
    expect(await outcomes()).toEqual([{ step: null, outcome: "done" }]);
  });

  it("goes on without an answer once its longest has passed, and takes none after", async () => {
    await aClient(1);
    await send();
    expect(await letGo(passAt(later(5)))).toEqual([]);
    expect(await letGo(passAt(later(7)))).toHaveLength(1);
    expect(await goOn(passAt(later(7)), PIGEONS, [SOURCE])).toHaveLength(1);
    expect(await answer("yes", later(8))).toEqual([]);
    expect(await kinds()).toEqual(["second_check_in"]);
  });

  it("takes no answer before it is begun, and keeps what follows for the hour where it has not come", async () => {
    await aClient(1);
    expect(await answer("yes", NOW)).toEqual([]);
    await send();
    expect(await answer("yes", later(1), 24)).toEqual([]);
    expect(await kinds()).toEqual([]);
    expect(await goOn(passAt(later(2)), PIGEONS, [SOURCE])).toHaveLength(1);
    expect(await goOn(passAt(later(3)), PIGEONS, [SOURCE])).toEqual([]);
    expect(await kinds()).toEqual(["first_check_in"]);
  });

  // Own hair patch has two kinds of run, each read by a query the other's runs are not found by.
  it("goes on in whichever kind of run it was begun, where the flow has two", async () => {
    const other: Source = {
      ...SOURCE,
      waits: ["never"],
      reads: (pass, bind) => ({ ...SOURCE.reads(pass, bind), stands: "r.subject_kind = 'person'" }),
    };
    const flow = [other, SOURCE];
    await aClient(1);
    await send();
    const came = { runId: flown[0]?.runId ?? "", step: "pigeon", result: "yes" };
    expect(await resultCame(passAt(later(1), 24), PIGEONS, flow, came)).toEqual([]);
    expect(await goOn(passAt(later(2)), PIGEONS, flow)).toHaveLength(1);

    await aClient(2);
    await send(later(3));
    const next = { runId: flown[1]?.runId ?? "", step: "pigeon", result: "yes" };
    expect(await resultCame(passAt(later(3)), PIGEONS, flow, next)).toHaveLength(1);
    expect(await kinds()).toEqual(["first_check_in", "first_check_in"]);
  });

  it("asks before it reaches anyone, and does twenty a pass, the earliest first", async () => {
    await aClient(1, false);
    for (let n = 2; n <= 23; n += 1) await aClient(n);
    await send();
    expect(flown).toHaveLength(19);
    await send(later(1));
    expect(flown).toHaveLength(22);
  });

  it("reads nothing before any city's hour has come", async () => {
    await aClient(1);
    expect(await send(NOW, 24)).toEqual([]);
    expect(await outcomes()).toEqual([]);
  });
});
