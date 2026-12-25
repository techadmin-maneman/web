// What a flow's page offers to add at each place (apps/ops/src/flows/adding.ts): only what the flow would take there.

import { describe, expect, it } from "vitest";
import {
  addsAt,
  addsIn,
  changesAt,
  countsAt,
  countsOpen,
  endingAt,
  firstPlaceFor,
  goesAt,
  goesOpen,
  latesOpen,
  leadsAt,
  partsOpen,
  pastsAt,
  placesFor,
  watchedAt,
  type AddTo,
} from "../../../../apps/ops/src/flows/adding.ts";
import { editingOf } from "../../../../apps/ops/src/flows/editing.ts";
import {
  BACK,
  callAdded,
  callId,
  fallAdded,
  messageAdded,
  OWN,
  waitAdded,
  waitOf,
} from "../../../../apps/ops/src/flows/flow-edit.ts";
import { treeOf } from "../../../../apps/ops/src/flows/flow-tree.ts";
import { openingAt } from "../../../../apps/ops/src/flows/flow-ways.ts";
import { nameWords, type FlowRead } from "../../../../apps/ops/src/flows/step-words.ts";
import { TEMPLATES } from "../../../../src/config/message-templates.ts";
import { settle } from "../../../../src/policy/flow-place.ts";
import { untrueIn } from "../../../../src/policy/flow-timing.ts";
import type { FlowFact, RunNow } from "../../../../src/policy/flow-walk.ts";
import { StepLocks } from "../../../../src/policy/flows.ts";
import { timesNamed } from "../../../../src/policy/time-words.ts";
import { databaseThrough } from "../../database/migrations.ts";
import { FLOW_READS, flowRead } from "./flow-reads.ts";

/** The flow as its page has it; given what is live, the flow is a draft over it. */
function addTo(flow: FlowRead, step_locks: StepLocks = {}, live?: FlowRead["definition"]): AddTo {
  const { definition } = flow;
  const version = { version: 1, published_at: "2026-12-01T00:00:00Z", published_by: null, problems: [], swapped: [] };
  const drafts = live === undefined ? [] : [{ ...version, version: 2, published_at: null, definition }];
  const versions = [...drafts, { ...version, definition: live ?? definition }];
  const send = () => Promise.resolve({ ok: true, body: null } as const);
  const editing = editingOf(
    { made: false, mark: "m", locked: false, step_locks, version: 1, versions },
    definition,
    send,
  );
  if (editing === null) throw new Error("nothing may be changed");
  return { flow, tree: treeOf(flow), editing };
}
const AFTER = addTo(flowRead("after"));

describe("what may be added at a place", () => {
  it("is each kind on a path with steps, and no end where the flow ends there already", () => {
    expect(addsAt(AFTER, "path:going_ahead:else")).toEqual(["message", "call", "wait", "branch", "fall", "end"]);
    const last = AFTER.flow.definition.steps.findLast((step) => step.kind !== "end" && step.kind !== "branch");
    if (last === undefined || !("next" in last)) throw new Error("no last step");
    expect(addsAt(AFTER, last.id)).not.toContain("end");
  });

  it("is nothing at a place that is not there", () => {
    expect(addsAt(AFTER, "path:nowhere:0")).toEqual([]);
  });

  it("is only after a message that goes at once, and never before it", () => {
    const db = databaseThrough();
    for (const id of ["tryon", "waitlist", "booking", "site", "recall", "moves", "referrals"]) {
      const flow = flowRead(id);
      const found = db.prepare("SELECT step_locks FROM flows WHERE id = ?").get(id)?.step_locks;
      const locks = StepLocks.parse(JSON.parse(String(found)));
      const places = addsIn(addTo(flow, locks));
      // One locked whole keeps what follows it too: those about money.
      const messages = flow.definition.steps.flatMap(({ id: step, kind }) =>
        kind === "message" && locks[step] !== "all" ? [step] : [],
      );
      const steps = [...places].flatMap(([place, kinds]) => (kinds.some((kind) => kind !== "fall") ? [place] : []));
      expect(steps.toSorted(), id).toEqual(messages.toSorted());
      for (const place of steps)
        expect(places.get(place)?.slice(0, 4), place).toEqual(["message", "call", "wait", "branch"]);
      // A fall-off of the whole flow may stand at its start.
      expect(places.get("start"), id).toEqual(["fall"]);
    }
  });

  it("is still offered after every other message once steps follow one, and the new wait may be changed", () => {
    const flow = flowRead("moves");
    const found = databaseThrough().prepare("SELECT step_locks FROM flows WHERE id = 'moves'").get()?.step_locks;
    const locks = StepLocks.parse(JSON.parse(String(found)));
    const [counted] = countsOpen(addTo(flow, locks), "cancelled");
    if (counted === undefined) throw new Error("nothing to count from");
    const wait = { id: "added_wait_1", counted, past: "on", unit: "days", many: 1 } as const;
    const waiting = waitAdded(flow, "cancelled", wait);
    if (waiting === null) throw new Error("no such edit");
    const message = { id: "added_message_1", template: `own_${"b2".repeat(12)}`, goes: "from_reminder_hour" } as const;
    const definition = messageAdded({ ...flow, definition: waiting }, wait.id, { ...message, late: "any" });
    if (definition === null) throw new Error("no such edit");
    const drafted = { ...flow, definition };
    const to = addTo(drafted, locks, flow.definition);

    const before = [...addsIn(addTo(flow, locks)).keys()].filter((place) => place !== "start");
    expect(before.length).toBeGreaterThan(1);
    const adds = addsIn(to);
    for (const place of before) expect(adds.get(place), place).toContain("message");
    expect(to.editing.allows(waitOf(drafted, flow.definition, wait.id, { unit: "days", many: 2 }))).toBe(true);
  });

  it("is nothing in a locked flow", () => {
    expect([...addsIn(addTo(flowRead("payments")))]).toEqual([]);
  });

  it("is nothing on the way to a locked step", () => {
    const { steps } = AFTER.flow.definition;
    const locked = steps.findLast((step) => step.kind === "message");
    if (locked === undefined) throw new Error("no message");
    const adds = addsIn(addTo(AFTER.flow, { [locked.id]: "place" }));
    expect(adds.get("start") ?? []).not.toContain("wait");
    expect(adds.get("start") ?? []).not.toContain("branch");
  });

  it("is a wait before a message whose words name its time too, held from going live once it moves it", () => {
    const day = addTo(flowRead("day"));
    expect(addsAt(day, "evening_before")).toContain("wait");
    const times = new Map([["visit_reminder_v1", timesNamed(TEMPLATES.visit_reminder_v1)]]);
    const counts = countsOpen(day, "evening_before");
    expect(counts).not.toEqual([]);
    for (const counted of counts) {
      const added = { id: "added", counted, past: "on", unit: "days", many: 3 } as const;
      const now = waitAdded(day.flow, "evening_before", added);
      expect(now && untrueIn(day.flow.definition, now, times)).toEqual([
        { step: "reminder", word: "tomorrow", wait: "added" },
      ]);
    }
  });

  it("starts on a phone after the last message that takes it, whatever paths aside the flow has", () => {
    const { definition } = AFTER.flow;
    let asked = 0;
    const allows: typeof AFTER.editing.allows = (now) => {
      asked += 1;
      return AFTER.editing.allows(now);
    };
    const adds = addsIn({ ...AFTER, editing: { ...AFTER.editing, allows } });
    // The parts that take a fall-off are tried once, not again at each place.
    expect(asked).toBeLessThan(200);
    expect((["wait", "branch", "fall"] as const).map((kind) => firstPlaceFor(kind, adds, definition))).toEqual([
      "last_nudge",
      "last_nudge",
      "last_nudge",
    ]);
    expect(watchedAt(AFTER, "last_nudge")).toBe("still_going_ahead:else");
    // The flow ends there already.
    expect(firstPlaceFor("end", adds, definition)).toBe("nudge");
    expect(firstPlaceFor("wait", new Map([["start", ["wait"]]]), definition)).toBe("start");
    expect(firstPlaceFor("end", new Map([["start", ["wait"]]]), definition)).toBeUndefined();
  });

  it("is taken by the flow wherever a menu offers it", () => {
    for (const flow of FLOW_READS) {
      const to = addTo(flow);
      for (const [place, kinds] of addsIn(to)) {
        if (kinds.includes("wait")) expect(countsAt(flow, place), `${flow.id} ${place}`).not.toEqual([]);
        if (kinds.includes("message")) expect(latesOpen(to, place), `${flow.id} ${place}`).toContain("any");
        if (kinds.includes("end")) expect(endingAt(to, place), `${flow.id} ${place}`).not.toBeNull();
        if (kinds.includes("fall")) expect(partsOpen(to), `${flow.id} ${place}`).toContain(watchedAt(to, place));
      }
      for (const [place] of placesFor(to, "wait")) expect(addsAt(to, place)).toContain("wait");
    }
  });
});

describe("a new message or call", () => {
  const OWN_MESSAGE = `own_${"a1".repeat(12)}`;

  it("goes at once, but never at midnight, as a wait in days ends", () => {
    const days = waitAdded(AFTER.flow, "start", {
      ...{ id: "added_wait_1", counted: { side: "after", moment: "visit" }, past: "on", unit: "days", many: 2 },
    });
    if (days === null) throw new Error("no such edit");
    const later = addTo({ ...AFTER.flow, definition: days });
    expect(goesOpen(later, "added_wait_1")).toEqual(["from_reminder_hour"]);
    expect(goesOpen(AFTER, "start")).toEqual(["any_time", "from_reminder_hour"]);
  });

  it("stands where it was put, what came next after it", () => {
    const next = openingAt(AFTER.flow, "start")?.now;
    const message = { id: "added_message_1", template: OWN_MESSAGE, goes: "any_time", late: "any" } as const;
    const call = { id: callId(), name: "First call", tries: 3, hours_apart: 2, longest: { hours: 24 } };
    const now = messageAdded(AFTER.flow, "start", message);
    const rung = callAdded(AFTER.flow, "start", call);
    expect(now?.steps.find(({ id }) => id === message.id)).toEqual({ ...message, kind: "message", next });
    const step = rung?.steps.find(({ id }) => id === call.id);
    expect(step).toEqual({
      ...{ ...call, kind: "call", script: { en: "", hi: "" }, asks: [] },
      ...{ hours: { from: 9, to: 21 }, next, if_none: next },
    });
    for (const each of [now, rung]) expect(AFTER.editing.allows(each)).toBe(true);
    if (step?.kind !== "call") throw new Error("no call");
    expect(nameWords(AFTER.flow, step)).toBe("First call");
  });

  it("finds out what its kind does", () => {
    const finds = [{ key: "wants", name: "Wants a demo", type: "yes_no" as const }];
    const call = {
      id: "ring",
      name: "First call",
      tries: 3,
      hours_apart: 2,
      longest: { hours: 24 },
      call_kind: "demo",
    };
    const flow = { ...AFTER.flow, call_kinds: [{ id: "demo", name: "Demo booking", finds, told: [], waits: false }] };
    const now = callAdded(flow, "start", call);
    expect(now?.steps.find(({ id }) => id === "ring")).toMatchObject({ call_kind: "demo", asks: finds });
    expect(AFTER.editing.allows(now)).toBe(true);
  });

  it("is a call of its own for each of two people adding at once", () => {
    expect(callId()).not.toBe(callId());
    expect(callId()).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
  });
});

describe("a new wait or branch", () => {
  it("goes on where it is past, and elsewhere only where that is not what comes next", () => {
    const { steps } = AFTER.flow.definition;
    const waits = new Set(steps.filter(({ kind }) => kind === "wait").map(({ id }) => id));
    const toWait = [...addsIn(AFTER).keys()].filter((place) => waits.has(openingAt(AFTER.flow, place)?.now ?? ""));
    expect(toWait).not.toEqual([]);
    for (const place of toWait) expect(pastsAt(AFTER.flow, place), place).not.toContain("skip");
    expect(pastsAt(AFTER.flow, "start")[0]).toBe("on");
    expect(pastsAt(AFTER.flow, "path:nowhere:0")).toEqual(["on"]);
  });

  it("sends nobody on to a wait that is not on their own way", () => {
    const { flow } = addTo(flowRead("day"));
    expect(pastsAt(flow, "which_reminder")).toEqual(["on", "end"]);
    const visit = new Date("2026-12-08T11:30:00Z");
    const before = (hours: number) => new Date(visit.valueOf() - hours * 3_600_000);
    /** The message sent 2 hours before a visit booked 5 hours ahead, to someone at a wait of 6 hours that skips. */
    const sentTo = (facts: readonly FlowFact[]) => {
      const counted = { side: "before", moment: "visit" } as const;
      const wait = { id: "added_wait_1", counted, past: "skip", unit: "hours", many: 6 } as const;
      const definition = waitAdded(flow, "which_reminder", wait);
      if (definition === null) throw new Error("no such edit");
      const run: RunNow = {
        event: "visit_booked",
        moments: { visit },
        since: before(5),
        facts: new Set(facts),
        done: new Map(),
        waiting: new Set(),
        answers: new Map(),
        sentAt: () => null,
        gone: () => false,
      };
      const placed = { ...definition, falls: definition.falls ?? [] };
      const look = (step: string | null, now: Date) =>
        step === null ? null : settle(placed, run, { step, left: null }, { now, valueOf: () => null });
      const booked = look("added_wait_1", before(5));
      return look(booked?.step ?? null, before(2))?.open?.step.id ?? null;
    };
    expect(sentTo([])).toBeNull();
    expect(sentTo(["demo"])).toBe("soon");
  });

  it("leads only to steps after its place", () => {
    const offered = leadsAt(AFTER.flow, "path:going_ahead:else").map(([id]) => id);
    expect(offered).toContain("end");
    expect(offered).not.toContain("going_ahead");
  });
});

describe("a new fall-off", () => {
  it("watches the nearest path around its place, else the whole flow", () => {
    expect(watchedAt(AFTER, "path:going_ahead:0")).toBe("going_ahead:0");
    expect(watchedAt(AFTER, "start")).toBe("flow");
  });

  it("offers no change that part watches already, and the way back only on a path fallen off to", () => {
    const { flow } = AFTER;
    const [first] = changesAt(flow, "going_ahead:else");
    if (first === undefined) throw new Error("nothing to watch for");
    const fall = { at: "going_ahead:else", happens: first, to: OWN };
    const definition = fallAdded(flow.definition, fall, { fall: "added_fall_1", end: "added_end_1" });
    expect(changesAt({ ...flow, definition }, "going_ahead:else")).not.toContain(first);
    expect(changesAt({ ...flow, definition }, "going_ahead:0")).toEqual(changesAt(flow, "going_ahead:0"));
    expect(goesAt(flow, "aside:lost_path")[0]).toBe(BACK);
    expect(goesAt(flow, "flow")).not.toContain(BACK);
  });
});
