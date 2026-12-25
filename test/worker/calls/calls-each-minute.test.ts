// The minute's jobs of a flow's calls, in their order: what was told of someone is looked at before their call is placed
// (src/scheduled/flow-jobs.ts).

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatPress } from "../../../src/config/whatsapp-menu.ts";
import { callsToLookAt } from "../../../src/domain/calls/calls.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { switchFlow } from "../../../src/domain/flows/switching.ts";
import { toldToStop } from "../../../src/domain/messages/stop-messages.ts";
import { readOpsInputs } from "../../../src/domain/platform/ops-settings.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import type { CronContext } from "../../../src/scheduled/cron.ts";
import { FLOW_JOBS } from "../../../src/scheduled/flow-jobs.ts";
import { countRowsRead, fakeDependencies, LOCAL_CONFIG } from "../basics.ts";
import { aTechnician, aVisit } from "../fixtures/index.ts";
import {
  PERSON,
  MOBILE,
  NOW,
  after,
  FLOW,
  run,
  theCall,
  theStep,
  idOfCall,
  ended,
  someoneToCall,
} from "./someone-to-call.ts";
import { LINES, type Line } from "./two-providers.ts";

beforeEach(someoneToCall);

it("opens none of the versions without a call to look for one, however many were published", async () => {
  await run("DELETE FROM flow_versions WHERE version = 3");
  await run(
    `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
     SELECT 'after', 100 + n.value, v.live_at, ${String(ENGINE)}, v.definition
     FROM flow_versions v, json_each('[1,2,3,4,5,6,7,8,9,10]') n WHERE v.flow_id = 'after' AND v.version = 2`,
  );
  const read = countRowsRead();
  expect((await callsToLookAt(env.DB)).flows).toEqual([]);
  expect(read()).toBeLessThan(5);
});

it.each([
  ["where its live version calls", "UPDATE flow_versions SET engine = engine", ["credits"]],
  [
    "not where only a later release's version calls",
    `UPDATE flow_versions SET engine = ${String(ENGINE + 1)} WHERE version = 3`,
    [],
  ],
  ["not where only its draft calls", "UPDATE flow_versions SET live_at = NULL WHERE version = 3", []],
  [
    "not where its version sends messages alone",
    'UPDATE flow_versions SET definition = replace(definition, \'"kind":"call"\', \'"kind":"message"\') WHERE version = 3',
    [],
  ],
])("looks at a flow each minute, %s", async (_, change, flows) => {
  await run(change);
  expect((await callsToLookAt(env.DB)).flows).toEqual(flows);
});

describe("the minute's jobs", () => {
  // Their run is of a flow a release has, after a demo done three hours ago.
  beforeEach(async () => {
    const at = after(-180).toISOString();
    await aTechnician({ id: "t1" });
    const visit = { id: "demo-1", person_id: PERSON, type: "consultation", status: "completed" } as const;
    await aVisit({ ...visit, window_start: at, technician_id: "t1" });
    await run(
      `INSERT INTO flow_versions (flow_id, version, live_at, engine, definition)
       SELECT 'after', 99, live_at, engine, definition FROM flow_versions WHERE flow_id = 'credits' AND version = 3`,
    );
    await run(
      "UPDATE flow_runs SET flow_id = 'after', version = 1, on_version = 99, subject_kind = 'appointment', subject_id = 'demo-1'",
    );
  });

  let told: string[];
  beforeEach(() => void (told = []));

  const runJob = async (now: Date, line: Line | null, messaging = true) => {
    const sent: unknown[] = [];
    const queue = { sendBatch: (batch: Iterable<unknown>) => Promise.resolve(void sent.push(...batch)) };
    const config = {
      ...LOCAL_CONFIG,
      settings: { ...LOCAL_CONFIG.settings, messaging: { ...LOCAL_CONFIG.settings.messaging, enabled: messaging } },
    };
    const context = {
      env: { ...env, MESSAGE_QUEUE: queue },
      deps: fakeDependencies({
        now: () => now,
        calling: line?.provider ?? null,
        alert: (message) => Promise.resolve(void told.push(message)),
      }),
      config,
      log: createLogger(),
      inputs: () => readOpsInputs(env.DB, now, createLogger()),
      budget: createCallBudget(40),
    } as unknown as CronContext;
    for (const job of FLOW_JOBS.filter(({ every }) => every === 1)) await job.run(context);
    return sent;
  };

  it("places a call, and queues what follows it", async () => {
    const line = LINES[0][1]();
    await runJob(NOW, line);
    line.ends(`${await idOfCall()}.1`, { result: "done", seconds: 70, answers: { bald: true } });
    expect(await runJob(after(3), line)).toHaveLength(1);
    expect(await ended()).toBe("done");
  });

  it.each(LINES)(
    "gives a call back while %s refuses our key, tells of it once, and places it after",
    async (_, make) => {
      const line = make();
      line.answers = "key";
      for (const at of [0, 1, 2, 60, 120]) await runJob(after(at), line);
      expect([await theCall(), await theStep()]).toMatchObject([{ state: "due", tries: 0 }, { state: "waiting" }]);
      expect(line.asked).toHaveLength(5);
      expect(told).toEqual([expect.stringContaining("Set a new key for the call provider")]);
      const isClosed = async () =>
        (await env.DB.prepare("SELECT resolved_at FROM alerts WHERE key = 'call_agents_key'").first("resolved_at")) !==
        null;
      expect(await isClosed()).toBe(false);
      line.answers = "placed";
      await runJob(after(121), line);
      expect(await theCall()).toMatchObject({ state: "placed", tries: 1 });
      expect(await isClosed()).toBe(true);
    },
  );

  it("writes no message while messages are off, and writes it once they are on", async () => {
    await run(
      'UPDATE flow_versions SET definition = json_set(definition, \'$.steps[1].paths[0].when\', json(\'[{"step":"first","result":"not_called"}]\')) WHERE version = 99',
    );
    await runJob(NOW, null, false);
    expect(await runJob(after(1440), null, false)).toEqual([]);
    expect(await theStep()).toEqual({ state: "done", result: "not_called" });
    expect(await ended()).toBeNull();
    expect(await runJob(after(1441), null)).toHaveLength(1);
  });

  describe("by what ops set", () => {
    const setRule = (name: string, value: object) =>
      run(
        "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES (?1, ?2, 'ops@localhost', ?3)",
        ...[name, JSON.stringify(value), NOW.toISOString()],
      );

    // NOW is 11:30 am.
    it.each([
      ["places none before the calls begin", { opens: 691, closes: 1260 }, 0],
      ["places none once they end", { opens: 540, closes: 690 }, 0],
      ["places one as they begin", { opens: 690, closes: 1260 }, 1],
      ["places one until they end", { opens: 540, closes: 691 }, 1],
    ])("%s", async (_what, hours, placed) => {
      const line = LINES[0][1]();
      await setRule("call_hours", hours);
      await runJob(NOW, line);
      expect(await theCall()).toMatchObject({ tries: placed });
      expect(line.asked).toHaveLength(placed);
    });

    it("rings no more where as many went unanswered as a day may have", async () => {
      const line = LINES[0][1]();
      await setRule("person_limits", { talks: 1, unanswered: 1, promotions: 1 });
      await runJob(NOW, line);
      line.ends(line.asked[0]?.reference ?? "", { result: "no_answer" });
      for (const at of [3, 125]) await runJob(after(at), line);
      expect(line.asked).toHaveLength(1);
    });

    it("talks with one person as often as a day may have", async () => {
      const visit = { id: "demo-2", person_id: PERSON, type: "consultation", status: "completed" } as const;
      await aTechnician({ id: "t2" });
      await aVisit({ ...visit, window_start: after(-180).toISOString(), technician_id: "t2" });
      await run(
        `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event, counted_from,
           moment_at, started_at) SELECT 'run-2', flow_id, version, on_version, person_id, subject_kind, 'demo-2', event,
           counted_from, moment_at, started_at FROM flow_runs`,
      );
      const line = LINES[0][1]();
      await setRule("person_limits", { talks: 2, unanswered: 3, promotions: 1 });
      await runJob(NOW, line);
      line.ends(line.asked[0]?.reference ?? "", { result: "done", seconds: 20 });
      await runJob(after(3), line);
      await runJob(after(4), line);
      expect(line.asked).toHaveLength(2);
    });
  });

  describe("once they write to us", () => {
    const flowWith = (falls: typeof FLOW.falls) => {
      const hello = { id: "hello", kind: "message", template: "first_check_in_v1", goes: "any_time", late: "any" };
      return JSON.stringify({ ...FLOW, falls, steps: [{ ...hello, next: "first" }, ...FLOW.steps] });
    };
    const leavesBy = (falls: typeof FLOW.falls) =>
      run("UPDATE flow_versions SET definition = ?1 WHERE version = 99", flowWith(falls));
    const says = (at: number, press: ChatPress | null = null) =>
      fileInbound(env.DB, { mobileE164: MOBILE, text: "Hi", providerMessageId: null, at: after(at), press });
    let line: Line;

    // A message went three hours ago, and the call after it waits for its hours.
    beforeEach(async () => {
      line = LINES[0][1]();
      await leavesBy([{ id: "replied", happens: "replied", next: "end" }]);
      await run(
        "INSERT INTO flow_steps_done (run_id, step, kind, state, result, at) VALUES ('run-1', 'hello', 'message', 'done', 'sent', ?1)",
        after(-180).toISOString(),
      );
      await run("DELETE FROM flow_events");
      await runJob(after(-120), line);
      expect(await theCall()).toMatchObject({ state: "due", tries: 0 });
      expect(line.asked).toEqual([]);
    });

    it.each([
      ["wrote", () => says(-60)],
      [
        "wrote twice",
        async () => {
          await says(-60);
          await says(-58);
        },
      ],
      ["asked to talk to us", () => says(-60, "talk")],
      [
        "wrote, and then changed their number",
        async () => {
          await says(-60);
          await run("UPDATE people SET mobile_e164 = '+919810000063'");
        },
      ],
    ] as const)("leaves the flow and is not called where they %s", async (_what, writes) => {
      await writes();
      await runJob(NOW, line);
      await runJob(after(1), line);
      expect(line.asked).toEqual([]);
      expect(await theCall()).toMatchObject({ state: "dropped", tries: 0 });
      expect(await ended()).toBe("left");
    });

    it.each([
      ["wrote before our message", () => says(-185)],
      ["only pressed another button of the menu", () => says(-60, "book")],
      [
        "wrote in a flow a reply does not end",
        async () => {
          await leavesBy([]);
          await says(-60);
        },
      ],
    ] as const)("is still called where they %s", async (_what, writes) => {
      await writes();
      await runJob(NOW, line);
      expect(line.asked).toHaveLength(1);
    });

    describe("while the call rings", () => {
      let stop: ReturnType<typeof vi.spyOn>;
      beforeEach(async () => {
        await runJob(NOW, line);
        expect(await theCall()).toMatchObject({ state: "placed", tries: 1 });
        stop = vi.spyOn(line.provider, "stop");
      });

      it("goes on, and what it came to is kept", async () => {
        // Sent just before it rang, and told of after.
        await says(-1);
        await runJob(after(3), line);
        expect(await ended()).toBe("left");
        expect(stop).not.toHaveBeenCalled();
        line.ends(`${await idOfCall()}.1`, { result: "done", seconds: 70, answers: { bald: true } });
        await runJob(after(6), line);
        expect(await theCall()).toMatchObject({ state: "ended", result: "done", answers: '{"bald":true}' });
      });

      it("is not tried again where nobody took it", async () => {
        await says(1);
        line.ends(`${await idOfCall()}.1`, { result: "no_answer" });
        await runJob(after(3), line);
        await runJob(after(180), line);
        expect(line.asked).toHaveLength(1);
        expect(await theCall()).toMatchObject({ state: "ended", result: "no_answer" });
      });

      it.each([
        [
          "ask us to stop",
          () => env.DB.batch(toldToStop(env.DB, { personId: PERSON, requestId: "r", now: NOW, source: "on_call" })),
        ],
        ["have the visit moved", () => run("UPDATE appointments SET window_start = '2026-10-12T06:00:00.000Z'")],
        [
          "are stopped with the flow by ops",
          async () => {
            const by = { actor: { kind: "staff" as const, id: "growth@maneman.in" }, requestId: "off", now: after(2) };
            const off = { id: "after", on: false, stop_them: true, others: {}, ...by };
            expect(await switchFlow(env.DB, off, createLogger())).toEqual({ kind: "done" });
          },
        ],
      ] as const)("is stopped all the same where they %s too", async (_what, change) => {
        await says(1);
        await change();
        await runJob(after(3), line);
        expect(stop).toHaveBeenCalledOnce();
      });

      it("is stopped where something else moved them, and they wrote long before", async () => {
        await run("UPDATE flow_runs SET ended_at = ?1, outcome = 'left'", NOW.toISOString());
        await runJob(after(3), line);
        expect(stop).toHaveBeenCalledOnce();
      });
    });
  });
});
