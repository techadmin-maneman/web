// The calls of a flow ops made (src/domain/flows/made-flows.ts, src/domain/calls/placing-calls.ts): begun the minute they
// start it, placed once, and followed by what they said. Everyone is made up. NOW is half past eleven in India.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { serveCalls } from "../../../src/domain/calls/placing-calls.ts";
import { fileInbound } from "../../../src/domain/care/file-inbound.ts";
import { madeSources, serveMadeFlows } from "../../../src/domain/flows/made-flows.ts";
import { moveTold } from "../../../src/domain/flows/moving.ts";
import { switchFlow } from "../../../src/domain/flows/switching.ts";
import { passOf } from "../../../src/domain/flows/timed.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import { ENGINE } from "../../../src/policy/flows.ts";
import { captureLogs, markDatabase } from "../basics.ts";
import { FLOW, MOBILE, PERSON, after, ended, idOfCall, limits, run, theStep } from "../calls/someone-to-call.ts";
import { LINES, type Line } from "../calls/two-providers.ts";
import { aConsent, aHold, aLead, aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { askToChange, confirmChange } from "../merging/merged.ts";
import { insertPerson } from "../tryon-fixtures.ts";
import { changedDuring, FIGURES } from "./timed-pass.ts";

let line: Line;
const passAt = (now: Date) => passOf({ db: env.DB, now, log: createLogger(), hours: 18, figures: FIGURES });
const look = async (at: number) =>
  serveMadeFlows(env.DB, () => Promise.resolve(passAt(after(at))), await madeSources(env.DB));
const calls = async (at: number) => {
  const calling = { provider: line.provider, settings: { allowlist: [] }, requestId: "calls", limits };
  const pass = () => Promise.resolve(passAt(after(at)));
  return serveCalls(env.DB, pass, await madeSources(env.DB), { ...calling, budget: createCallBudget(40) });
};
/** A minute as the cron has it: who started the flows, then their calls. */
const minute = async (at: number) => {
  await look(at);
  return (await calls(at)).messages;
};

const text = (definition: object) => JSON.stringify(definition);

async function aFlow(id: string, event = "number_left", more: object = {}): Promise<void> {
  const at = after(-10).toISOString();
  await run(
    `INSERT INTO flows (id, name, position, is_on, locked, step_locks, begins_at, made_at)
     VALUES (?1, ?1, 90, 1, 0, '{}', ?2, ?2)`,
    id,
    at,
  );
  await run(
    "INSERT INTO flow_versions (flow_id, version, live_at, published_at, engine, definition) VALUES (?1, 1, ?2, ?2, ?3, ?4)",
    ...[id, at, ENGINE, text({ ...FLOW, starts: [{ event, often: "once_a_person" }], ...more })],
  );
}

beforeEach(async () => {
  captureLogs();
  await markDatabase();
  line = LINES[0][1]();
  await insertPerson(PERSON, MOBILE, "Karan Bhatia");
  await aConsent(PERSON);
  await aFlow("ring-new");
  await aLead(PERSON, { source: "form", created_at: after(-1).toISOString() });
  await run("UPDATE leads SET number_proved_at = created_at");
});

it("rings who left a number, once, in that minute, and goes on by what they said", async () => {
  await minute(0);
  await minute(1);
  expect(line.asked).toHaveLength(1);
  line.ends(`${await idOfCall()}.1`, { result: "done", seconds: 70, note: "Wears one.", answers: { bald: true } });
  expect(await minute(3)).toHaveLength(1);
  expect(await env.DB.prepare("SELECT kind FROM outbound_messages").first("kind")).toBe("first_check_in");
  await minute(4);
  expect(await ended()).toBe("done");
  expect(line.asked).toHaveLength(1);
});

it("rings for each flow ops made, and leaves its call going, however many came after it", async () => {
  const stop = vi.spyOn(line.provider, "stop");
  await aFlow("ring-writers", "messaged_us");
  await minute(0);
  await minute(1);
  await minute(4);
  expect(line.asked).toHaveLength(1);
  expect(await env.DB.prepare("SELECT state FROM calls").first("state")).toBe("placed");
  expect(stop).not.toHaveBeenCalled();
});

it("rings them for one of two flows that begin a call at once", async () => {
  await aFlow("ring-too");
  await minute(0);
  await minute(1);
  expect(line.asked).toHaveLength(1);
});

it.each([
  ["rings whoever is left to finish", false, 1],
  ["rings nobody who was stopped", true, 0],
])("%s as their flow is switched off before the call", async (_, stop_them, rung) => {
  await look(0);
  const by = { actor: { kind: "staff", id: "ravi" }, requestId: "off", now: after(0.5) } as const;
  const off = { id: "ring-new", on: false, stop_them, others: {} };
  expect(await switchFlow(env.DB, { ...off, ...by }, createLogger())).toEqual({ kind: "done" });
  await minute(1);
  await minute(2);
  expect(line.asked).toHaveLength(rung);
});

it.each([
  [
    "wrote",
    () => fileInbound(env.DB, { mobileE164: MOBILE, text: "Don't ring", providerMessageId: null, at: after(1) }),
  ],
  ["was erased", () => run("UPDATE people SET erased_at = ?1", after(1).toISOString())],
])("does not ring one who %s before it was placed", async (_, happens) => {
  await look(0);
  expect(await theStep()).toEqual({ state: "waiting", result: null });
  await happens();
  await calls(2);
  await minute(3);
  expect(line.asked).toEqual([]);
});

it.each([
  ["before we looked", -1],
  ["once they were in the flow", 0],
])("rings the number they have by then, once, where it changed %s", async (_, looked) => {
  if (looked === 0) await look(0);
  await askToChange("change", PERSON, "+919810000063", after(1));
  await confirmChange("change", after(1));
  await minute(2);
  await minute(3);
  expect(line.asked.map(({ mobileE164 }) => mobileE164)).toEqual(["+919810000063"]);
  expect((await env.DB.prepare("SELECT id FROM flow_runs").all()).results).toHaveLength(1);
});

it("rings them after a message whose own check asks whether it went", async () => {
  const [first, ...rest] = FLOW.steps;
  const steps = [
    {
      id: "asked",
      kind: "branch",
      paths: [{ when: [{ sent: ["told"], within: { days: 1 } }], next: "end" }],
      otherwise: "told",
    },
    { id: "told", kind: "message", template: "first_check_in_v1", goes: "any_time", late: "any", next: "first" },
    first,
    ...rest,
  ];
  const starts = [{ event: "number_left", often: "once_a_person" }];
  await run("UPDATE flow_versions SET definition = ?1 WHERE flow_id = 'ring-new'", text({ ...FLOW, starts, steps }));
  expect(await look(0)).toMatchObject({ messages: [expect.any(String)] });
  await minute(1);
  await minute(2);
  expect(line.asked).toHaveLength(1);
});

describe("ahead of a visit", () => {
  const VISIT = "2026-10-06T09:30:00.000Z";
  const change = async (to: string) => {
    await run(`UPDATE appointments SET ${to}`);
    // Looked at already.
    await run("DELETE FROM flow_events");
  };

  beforeEach(async () => {
    await run("DELETE FROM flow_versions WHERE flow_id = 'ring-new'");
    await run("DELETE FROM flows WHERE id = 'ring-new'");
    const until = { before: "visit", by: { days: 1 } };
    const steps = [{ id: "evening_before", kind: "wait", until, next: "first" }, ...FLOW.steps];
    await aFlow("ring-ahead", "visit_booked", { steps });
    await aTechnician({ id: "t1" });
    const visit = { id: "visit-1", person_id: PERSON, type: "service", status: "scheduled" } as const;
    await aVisit({ ...visit, window_start: VISIT, technician_id: "t1", first_seen_at: after(-1).toISOString() });
  });

  it.each([
    ["moved", "window_start = '2026-10-13T09:30:00.000Z'"],
    ["called off", "status = 'cancelled'"],
  ])("waits while it is %s, and is placed once it is as it was", async (_, to) => {
    await look(0);
    expect(await theStep()).toEqual({ state: "waiting", result: null });
    await change(to);
    await minute(1);
    expect(line.asked).toEqual([]);
    await change(`window_start = '${VISIT}', status = 'scheduled'`);
    await minute(2);
    expect(line.asked).toHaveLength(1);
  });

  describe("moved once its call is due", () => {
    const DAY = 24 * 60;
    const NEXT = "2026-10-13T09:30:00.000Z";
    const moveTo = async (start: string, at: number) => {
      await run("UPDATE appointments SET window_start = ?1", start);
      await moveTold({ db: env.DB, now: after(at), log: createLogger() }, () => Promise.resolve(FIGURES));
    };

    it.each([
      ["before its call was made", () => Promise.resolve(null)],
      ["with its call waiting for its hour", () => calls(-120)],
    ])("rings the day before its new date alone, moved %s", async (_, before) => {
      await look(0);
      await before();
      await moveTo(NEXT, 1);
      for (const at of [1, 12 * 60, DAY, 6 * DAY]) await minute(at);
      expect(line.asked).toEqual([]);
      await minute(7 * DAY);
      await minute(7 * DAY + 1);
      expect(line.asked).toHaveLength(1);
      line.ends(line.asked[0]?.reference ?? "", { result: "done", seconds: 40 });
      await minute(7 * DAY + 4);
      expect(await ended()).toBe("done");
    });

    it("rings the day before the visit that took its place alone, as a late move is charged", async () => {
      await look(0);
      const at = after(1).toISOString();
      const theirs = { person_id: PERSON, technician_id: "t1" };
      await aVisit({ ...theirs, id: "visit-2", type: "service", window_start: NEXT, first_seen_at: at });
      await aHold({ ...theirs, id: "h", appointment_id: "visit-2", state: "booked", move_kind: "replace" });
      const late = { kind: "replaced", notice: "late", was_start: VISIT, created_at: at } as const;
      const change = { id: "r", appointment_id: "visit-1", person_id: PERSON, hold_id: "h", ...late };
      await writeRow("visit_changes", change, {});
      await run("UPDATE appointments SET status = 'cancelled' WHERE id = 'visit-1'");
      await run("DELETE FROM flow_events");
      await look(1);
      await moveTold({ db: env.DB, now: after(2), log: createLogger() }, () => Promise.resolve(FIGURES));
      expect(await theStep()).toBeNull();
      for (const minutes of [2, 12 * 60, DAY, 6 * DAY]) await minute(minutes);
      expect(line.asked).toEqual([]);
      for (const minutes of [0, 1]) await minute(7 * DAY + minutes);
      expect(line.asked).toHaveLength(1);
    });

    it("rings that day after all where it is moved back", async () => {
      await look(0);
      await moveTo(NEXT, 1);
      await minute(1);
      await moveTo(VISIT, 2);
      await minute(2);
      expect(line.asked).toHaveLength(1);
    });

    it("rings the day before its new date where it rang, was moved and is to be tried again", async () => {
      await minute(0);
      await run("UPDATE appointments SET window_start = ?1", NEXT);
      await run("UPDATE flow_events SET looked_at = ?1", after(1).toISOString());
      line.ends(line.asked[0]?.reference ?? "", { result: "no_answer" });
      await minute(3);
      await moveTold({ db: env.DB, now: after(4), log: createLogger() }, () => Promise.resolve(FIGURES));
      for (const at of [4, 200, DAY]) await minute(at);
      expect(line.asked).toHaveLength(1);
      await minute(7 * DAY);
      expect(line.asked).toHaveLength(2);
    });

    it("keeps its call for the day it was where it is moved to today, as it may be moved again", async () => {
      await look(0);
      await moveTo("2026-10-05T12:30:00.000Z", 1);
      await minute(1);
      expect(line.asked).toEqual([]);
      expect(await theStep()).toEqual({ state: "waiting", result: null });
      await moveTo(VISIT, 2);
      await minute(2);
      expect(line.asked).toHaveLength(1);
    });
  });

  describe("moved to a day with no time left for its call", () => {
    const DAY = 24 * 60;
    const TODAY = "2026-10-05T12:30:00.000Z";
    const LATER = "2026-10-14T09:30:00.000Z";
    const moveTo = async (start: string, at: number) => {
      await run("UPDATE appointments SET window_start = ?1", start);
      await moveTold({ db: env.DB, now: after(at), log: createLogger() }, () => Promise.resolve(FIGURES));
    };
    /** Booked for the 13th, moved to this evening, and its flow gone on without the call. */
    const goneOn = async () => {
      await run("UPDATE appointments SET window_start = '2026-10-13T09:30:00.000Z'");
      await look(0);
      await moveTo(TODAY, 1);
      for (const at of [1, 2, 3, 4]) await minute(at);
      expect(line.asked).toEqual([]);
      expect(await ended()).toBe("done");
    };
    const until = async (days: number) => {
      for (const at of [6, DAY, days * DAY, days * DAY + 1]) await minute(at);
    };

    beforeEach(() => run("DELETE FROM flow_events"));

    it("rings the day before the day it is moved on to, once, and tells them nothing twice", async () => {
      // What follows the call sends a message, however it went.
      await run("UPDATE flow_versions SET definition = json_set(definition, '$.steps[2].otherwise', 'quiet')");
      await goneOn();
      await moveTo(LATER, 5);
      await minute(6);
      await minute(DAY);
      expect(line.asked).toEqual([]);
      await until(8);
      expect(line.asked).toHaveLength(1);
      line.ends(line.asked[0]?.reference ?? "", { result: "done", seconds: 40 });
      await minute(8 * DAY + 4);
      expect(await ended()).toBe("done");
      const { results } = await env.DB.prepare("SELECT kind FROM outbound_messages").all();
      expect(results).toHaveLength(1);
    });

    it("rings the day before its new date where that evening had no hour left for it", async () => {
      const text = '{"opens":540,"closes":1020}';
      const set =
        "INSERT INTO ops_settings (name, value, set_by, set_at) VALUES ('call_hours', ?1, 'neha@example.com', ?2)";
      await run(set, text, after(0).toISOString());
      await look(0);
      // Ten past five: its own hours are over at seven, and those ops set at five.
      for (const at of [340, 341]) await minute(at);
      expect([line.asked.length, await ended()]).toEqual([0, "done"]);
      await moveTo(LATER, 345);
      await until(8);
      expect(line.asked).toHaveLength(1);
    });

    it("rings nobody again for a visit moved after they were rung", async () => {
      await minute(0);
      line.ends(line.asked[0]?.reference ?? "", { result: "done", seconds: 40 });
      await minute(3);
      expect(await ended()).toBe("done");
      await moveTo(LATER, 5);
      await until(8);
      expect(line.asked).toHaveLength(1);
    });

    it.each([
      ["whose flow is off", "UPDATE flows SET is_on = 0"],
      ["who was taken out of it", "UPDATE flow_runs SET outcome = 'left'"],
      ["who was erased", "UPDATE people SET erased_at = '2026-10-05T06:04:00.000Z'"],
      ["whose visit is called off", "UPDATE appointments SET status = 'cancelled'"],
    ])("rings nobody %s", async (_, change_) => {
      await goneOn();
      await run(change_);
      await moveTo(LATER, 5);
      await until(8);
      expect(line.asked).toEqual([]);
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(0);
    });

    it("rings nobody whose flow goes off as they are brought back", async () => {
      await goneOn();
      await run("UPDATE appointments SET window_start = ?1", LATER);
      let batches = 0;
      // The first reads whom to look at; the second brings them back.
      const db = changedDuring(async () => {
        batches += 1;
        if (batches === 2) await run("UPDATE flows SET is_on = 0");
      });
      await moveTold({ db, now: after(5), log: createLogger() }, () => Promise.resolve(FIGURES));
      expect(batches).toBe(2);
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(0);
      expect((await theStep())?.state).toBe("done");
    });

    it("rings nobody whose reply stopped the call, though they were sent a message after it", async () => {
      const falls = text([{ id: "wrote", happens: "replied", next: "quiet" }]);
      await run("UPDATE flow_versions SET definition = json_set(definition, '$.falls', json(?1))", falls);
      await look(0);
      // Made, and waiting for its hour.
      await calls(-120);
      expect(await env.DB.prepare("SELECT state FROM calls").first("state")).toBe("due");
      await fileInbound(env.DB, { mobileE164: MOBILE, text: "Can we move it?", providerMessageId: null, at: after(1) });
      await moveTo(VISIT, 2);
      for (const at of [2, 3, 4]) await minute(at);
      expect(await ended()).toBe("done");
      await moveTo(LATER, 5);
      await until(8);
      expect(line.asked).toEqual([]);
    });

    it.each([
      ["before the move is looked at", () => look(5)],
      ["after it", () => Promise.resolve()],
    ])("rings them once where the move starts the flow again, %s", async (_, looks) => {
      const starts = ["visit_booked", "visit_moved"].map((event) => ({ event, often: "every_time" }));
      await run("UPDATE flow_versions SET definition = json_set(definition, '$.starts', json(?1))", text(starts));
      await goneOn();
      await run(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, created_at)
         SELECT 'moved-on', id, person_id, 'moved', 'free', window_start, ?1 FROM appointments`,
        after(5).toISOString(),
      );
      await run("UPDATE appointments SET window_start = ?1", LATER);
      await looks();
      await moveTo(LATER, 5);
      await minute(6);
      expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_runs WHERE ended_at IS NULL").first("n")).toBe(1);
      await until(8);
      expect(line.asked).toHaveLength(1);
    });
  });

  it("stops one that rings as it is moved", async () => {
    const stop = vi.spyOn(line.provider, "stop");
    await minute(0);
    expect(line.asked).toHaveLength(1);
    await minute(3);
    expect(stop).not.toHaveBeenCalled();
    await change("window_start = '2026-10-13T09:30:00.000Z'");
    await minute(6);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
