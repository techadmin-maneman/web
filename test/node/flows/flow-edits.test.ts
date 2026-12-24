// What an edit of a flow may not do (src/policy/flow-edits.ts).

import { describe, expect, it } from "vitest";
import { editProblems, fromTheHour, madeEditProblems } from "../../../src/policy/flow-edits.ts";
import { swappedWaits } from "../../../src/policy/flow-lengths.ts";
import type { FlowDefinition, FlowStep, StepLocks } from "../../../src/policy/flows.ts";

const message = (id: string, next: string): Extract<FlowStep, { kind: "message" }> => ({
  id,
  kind: "message",
  template: `${id}_v1`,
  goes: "from_reminder_hour",
  late: "any",
  next,
});
const wait = (id: string, days: number, next: string): FlowStep => ({
  id,
  kind: "wait",
  until: { after: "visit", by: { days } },
  next,
});
const end: FlowStep = { id: "end", kind: "end", outcome: "done" };

const flow = (steps: FlowStep[], more: Partial<FlowDefinition> = {}): FlowDefinition => ({
  starts: [{ event: "visit_booked", often: "anew" }],
  only_for: [],
  leaves: [],
  falls: [],
  steps,
  ...more,
});

const booked = { ...message("booked", "two_days"), goes: "any_time" } as const;
const nudge = message("nudge", "arrived");
const arrived = message("arrived", "end");
const was = flow([booked, wait("two_days", 2, "nudge"), nudge, arrived, end]);
const LOCKS: StepLocks = { booked: "place", arrived: "all" };

describe("an edit of a flow", () => {
  it("may change a wait, switch a message off and add a step after one locked in its place", () => {
    const steps = [
      { ...booked, next: "day" },
      wait("day", 1, "two_days"),
      wait("two_days", 3, "nudge"),
      { ...nudge, off: true as const },
      arrived,
      end,
    ];
    // The step added stands before `arrived`, which is locked whole.
    expect(editProblems(was, flow(steps), { booked: "place" })).toEqual([]);
    expect(editProblems(was, flow(steps), LOCKS)).toEqual(["arrived is locked and moved"]);
  });

  it("may switch off a message locked in its place, and not one locked whole", () => {
    const off = (id: string) => flow(was.steps.map((step) => (step.id === id ? { ...step, off: true } : step)));
    expect(editProblems(was, off("booked"), LOCKS)).toEqual([]);
    expect(editProblems(was, off("arrived"), LOCKS)).toEqual(["arrived is locked and changed"]);
  });

  it("may not delay a message locked in its place, by its hour or by a step before it", () => {
    const later = flow([{ ...booked, goes: "from_reminder_hour" }, ...was.steps.slice(1)]);
    expect(editProblems(was, later, { booked: "place" })).toEqual(["booked is locked and changed"]);
    const hour: FlowStep = { id: "hour", kind: "wait", until: { after: "visit", by: { hours: 1 } }, next: "booked" };
    const delayed = flow([hour, ...was.steps]);
    expect(editProblems(was, delayed, { booked: "place" })).toEqual(["booked is locked and moved"]);
  });

  it("may not send a locked message another way by the branch above it, and may add to that branch's other path", () => {
    const branch = (fact: "demo" | "paid", otherwise: string): FlowStep => ({
      id: "what",
      kind: "branch",
      paths: [{ when: [{ fact }], next: "booked" }],
      otherwise,
    });
    const told = message("booked", "end");
    const branched = flow([branch("demo", "nudge"), told, message("nudge", "end"), end]);
    const locks: StepLocks = { booked: "place" };
    const asked = flow([branch("paid", "nudge"), ...branched.steps.slice(1)]);
    expect(editProblems(branched, asked, locks)).toEqual(["booked is locked and moved"]);
    const day: FlowStep = { id: "day", kind: "wait", until: { after: "trigger", by: { days: 1 } }, next: "nudge" };
    const added = flow([branch("demo", "day"), day, ...branched.steps.slice(1)]);
    expect(editProblems(branched, added, locks)).toEqual([]);
  });

  it("may not leave a message with no wait before it, where it had one", () => {
    const without = flow([message("booked", "nudge"), nudge, arrived, end]);
    expect(editProblems(was, without, {})).toEqual(["nudge has no wait before it", "arrived has no wait before it"]);
    const other = flow([message("booked", "day"), wait("day", 1, "nudge"), nudge, arrived, end]);
    expect(editProblems(was, other, {})).toEqual([]);
  });

  it("may not say that who came too late goes where all do, as that would hold the message there back from them", () => {
    const past = (next: string, if_past: string): FlowStep => ({
      id: "two_days",
      kind: "wait",
      until: { after: "visit", by: { days: 2 }, if_past },
      next,
    });
    const on = (step: FlowStep) => flow([booked, step, nudge, arrived, end]);
    expect(editProblems(was, on(past("nudge", "nudge")), {})).toEqual(["two_days says past what follows it anyway"]);
    expect(editProblems(on(past("nudge", "nudge")), on(past("nudge", "nudge")), {})).toEqual([]);
    expect(editProblems(was, on(past("nudge", "end")), {})).toEqual([]);
    // The page itself skips to a wait or an end that is next, where no message is held back.
    const week = flow([booked, past("week", "week"), wait("week", 7, "nudge"), nudge, arrived, end]);
    expect(editProblems(was, week, {})).toEqual([]);
  });

  it("may not have a message go at once after a wait in days, but for one that did already", () => {
    const hours: FlowStep = { id: "hours", kind: "wait", until: { after: "visit", by: { hours: 3 } }, next: "nudge" };
    const atOnce = { ...message("nudge", "end"), goes: "any_time" } as const;
    const told = message("booked", "hours");
    const base = flow([told, hours, atOnce, end]);
    const night = ["nudge goes at once after a wait in days"];
    // Its wait put in days, a wait in days put between, and one switched off, which may be switched on again.
    const inDays = flow([told, { ...hours, until: { after: "visit", by: { days: 0 } } }, atOnce, end]);
    const between = flow([told, { ...hours, next: "day" }, wait("day", 1, "nudge"), atOnce, end]);
    const off = flow([...inDays.steps.slice(0, 2), { ...atOnce, off: true }, end]);
    for (const now of [inDays, between, off]) {
      expect(editProblems(base, now, {})).toEqual(night);
      expect(editProblems(base, fromTheHour(base, now), {})).toEqual([]);
      expect(fromTheHour(base, now).steps.find(({ id }) => id === "nudge")).toMatchObject({
        goes: "from_reminder_hour",
      });
    }
    // By a branch between them too.
    const which: FlowStep = {
      id: "which",
      kind: "branch",
      paths: [{ when: [{ fact: "demo" }], next: "nudge" }],
      otherwise: "end",
    };
    const branched = flow([told, { ...hours, next: "day" }, wait("day", 1, "which"), which, atOnce, end]);
    expect(editProblems(base, branched, {})).toEqual(night);
    const longer = flow([told, wait("hours", 9, "nudge"), atOnce, end]);
    expect(editProblems(inDays, longer, {})).toEqual([]);
    expect(fromTheHour(inDays, longer)).toBe(longer);
    expect(fromTheHour(base, base)).toBe(base);
  });

  it(
    "is looked over once for each wait, however many ways part and meet again before a message",
    { timeout: 4000 },
    () => {
      const layers = 11;
      const parted = Array.from({ length: layers }, (_, at): FlowStep[] => {
        const next = at === layers - 1 ? "nudge" : `ask_${String(at + 1)}`;
        const waits = [1, 2, 3].map((hours): FlowStep => ({
          id: `wait_${String(at)}_${String(hours)}`,
          kind: "wait",
          until: { after: "visit", by: { hours: at * 3 + hours } },
          next,
        }));
        const ways = [{ fact: "demo" }, { fact: "fit_booked" }].map((asks, way) => ({
          when: [asks],
          next: waits[way]?.id ?? "",
        }));
        return [
          { id: `ask_${String(at)}`, kind: "branch", paths: ways, otherwise: waits[2]?.id ?? "" } as FlowStep,
          ...waits,
        ];
      }).flat();
      const now = flow([message("booked", "ask_0"), ...parted, { ...message("nudge", "end"), goes: "any_time" }, end]);
      expect(editProblems(now, now, {})).toEqual([]);
    },
  );

  it("may not have one go at once after a short wait that a wait in days outlasts", () => {
    const after = (until: Extract<FlowStep, { kind: "wait" }>["until"]) =>
      flow([
        { ...message("booked", "two_days"), goes: "any_time" },
        wait("two_days", 2, "short"),
        { id: "short", kind: "wait", until, next: "nudge" },
        { ...message("nudge", "end"), goes: "any_time" },
        end,
      ]);
    const base = after({ after: "visit", by: { hours: 72 } });
    const night = ["nudge goes at once after a wait in days"];
    // Its time has come before the two days are over, so nobody waits for it; or from another time, so it may have.
    expect(editProblems(base, after({ after: "visit", by: { hours: 3 } }), {})).toEqual(night);
    expect(editProblems(flow([...base.steps]), after({ after: "service_due", by: { hours: 72 } }), {})).toContain(
      night[0],
    );
    expect(editProblems(base, after({ after: { step: "booked" }, by: { hours: 3 } }), {})).toEqual(night);
    expect(editProblems(base, base, {})).toEqual([]);
  });

  it("may have one go at once after a wait in days with a time of day, unless one before it outlasts that", () => {
    const at = (days: number, until: string): FlowStep => ({
      ...{ id: "morning", kind: "wait", next: "nudge" },
      until: { after: "visit", by: { days }, at: until },
    });
    const goes = { ...message("nudge", "end"), goes: "any_time" as const };
    expect(madeEditProblems(flow([at(1, "10:00"), goes, end]))).toEqual([]);
    // Two days after the visit it is past 10 am the day after it, so nobody waits for that.
    const night = ["nudge goes at once after a wait in days"];
    expect(madeEditProblems(flow([wait("two_days", 2, "morning"), at(1, "10:00"), goes, end]))).toEqual(night);
    expect(madeEditProblems(flow([wait("two_days", 2, "morning"), at(2, "10:00"), goes, end]))).toEqual([]);
    // Nothing says whether 30 hours after a visit is before 10 am the day after it.
    const hours: FlowStep = { id: "hours", kind: "wait", until: { after: "visit", by: { hours: 30 } }, next: "nudge" };
    expect(
      swappedWaits(flow([{ ...at(1, "10:00"), next: "hours" } as FlowStep, hours, goes, end]), () => null),
    ).toEqual([]);
  });

  it("may not have one go at once after a call that a wait in days with no time of day leads to", () => {
    const goes = { ...message("nudge", "end"), goes: "any_time" as const };
    const ring = (next: string, none = next) =>
      ({
        ...{ id: "ring", kind: "call", script: { en: "", hi: "" }, asks: [], tries: 1, hours_apart: 1 },
        ...{ hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: none, next },
      }) as const satisfies FlowStep;
    const night = ["nudge goes at once after a wait in days"];
    const after = (call: FlowStep) => flow([wait("day", 1, "ring"), call, goes, end]);
    // Whichever way it is come to: somebody who may not be called is past it that minute.
    for (const call of [ring("nudge"), ring("nudge", "end"), ring("end", "nudge")])
      expect(madeEditProblems(after(call))).toEqual(night);
    expect(madeEditProblems(after({ ...ring("end", "nudge"), off: true }))).toEqual(night);
    const base = after(ring("end"));
    expect(editProblems(base, fromTheHour(base, after(ring("nudge"))), {})).toEqual([]);
    // A time of day at the wait, or no wait in days before the call, leaves it as it is.
    const at: FlowStep = {
      ...{ id: "day", kind: "wait", next: "ring" },
      until: { after: "visit", by: { days: 1 }, at: "10:00" },
    };
    for (const steps of [
      [at, ring("nudge"), goes, end],
      [ring("nudge"), goes, end],
    ])
      expect(madeEditProblems(flow(steps))).toEqual([]);
  });

  it("may link to no setting the flow did not, nor add to one it does", () => {
    const linked = (by: object) =>
      flow([
        booked,
        { ...wait("two_days", 2, "nudge"), until: { after: "visit", by } } as FlowStep,
        nudge,
        arrived,
        end,
      ]);
    const first = { days: { setting: "check_in_days", key: "first" } };
    const base = linked(first);
    expect(editProblems(base, base, LOCKS)).toEqual([]);
    for (const days of [
      { setting: "po_second_approval_above_rupees" },
      { ...first.days, key: "second" },
      { ...first.days, plus: 1 },
    ]) {
      expect(editProblems(base, linked({ days }), {})).toEqual([`it links to ${days.setting}, which the flow did not`]);
    }
    expect(editProblems(base, linked({ days: 4 }), {})).toEqual([]);
    const late = { ...nudge, late: { hours: { setting: "no_such_setting" } } } as FlowStep;
    expect(editProblems(was, flow([booked, wait("two_days", 2, "nudge"), late, arrived, end]), {})).toEqual([
      "it links to no_such_setting, which the flow did not",
    ]);
  });

  it("may not grow past what any flow needs, in steps, in ways or in text", () => {
    const when = [{ fact: "demo" as const }];
    const branch = (paths: number): FlowStep => ({
      id: "ask",
      kind: "branch",
      paths: Array.from({ length: paths }, () => ({ when, next: "end" })),
      otherwise: "end",
    });
    const large = ["it is too large"];
    const steps = Array.from({ length: 151 }, (_, at) => wait(`w${String(at)}`, 1, "end"));
    expect(editProblems(was, flow([...was.steps, ...steps]), {})).toEqual(large);
    expect(editProblems(was, flow([...was.steps, branch(201)]), {})).toEqual(large);
    expect(editProblems(was, flow([...was.steps, branch(200)]), {})).toEqual([]);
    const many = Array.from({ length: 4000 }, () => ({ fact: "demo" as const }));
    const asksMuch: FlowStep = { id: "ask", kind: "branch", paths: [{ when: many, next: "end" }], otherwise: "end" };
    expect(editProblems(was, flow([...was.steps, asksMuch]), {})).toEqual(large);
    expect(madeEditProblems(flow([...was.steps, asksMuch]))).toEqual(large);
  });

  it("may not leave anyone waiting for good in a flow ops made, nor name a path past its box", () => {
    const waits: FlowStep = {
      id: "reply",
      kind: "wait",
      until: { events: ["visit_booked"], longest: null, if_none: null },
      next: "end",
    };
    const asides = [{ id: "aside_1", name: "x".repeat(61), falls: [], next: "end" }];
    expect(madeEditProblems({ ...flow([waits, end]), asides })).toEqual([
      "aside_1 has too long a name",
      "reply waits with no longest",
    ]);
  });

  it("may not show a setting the engine reads for no flow, nor ask more of whom a flow ops made is for than it can", () => {
    const linked = (setting: string) =>
      flow([{ id: "days", kind: "wait", until: { after: "visit", by: { days: { setting } } }, next: "end" }, end]);
    expect(madeEditProblems(linked("own_patch_nudge_days"))).toEqual([]);
    expect(madeEditProblems(linked("po_second_approval_above_rupees"))).toEqual([
      "it links to po_second_approval_above_rupees, which no flow may",
    ]);
    const onlyFor = (only_for: FlowDefinition["only_for"]) => madeEditProblems({ ...flow([end]), only_for });
    expect(onlyFor(["lead", { came_by: "spring" }])).toEqual([]);
    const refused = ["it is only for the same people twice, or for two links"];
    expect(onlyFor(["lead", "lead"])).toEqual(refused);
    expect(onlyFor([{ came_by: "spring" }, { came_by: "summer" }])).toEqual(refused);
  });

  it("may not lead anyone to a locked step by a fall-off, nor take one that does away", () => {
    const led = { ...was, falls: [{ id: "fall_1", happens: "demo_lost" as const, next: "arrived" }] };
    expect(editProblems(was, led, LOCKS)).toEqual(["arrived is locked and moved"]);
    expect(editProblems(led, was, LOCKS)).toEqual(["arrived is locked and moved"]);
    const elsewhere = { ...was, falls: [{ id: "fall_1", happens: "demo_lost" as const, next: "end" }] };
    expect(editProblems(was, elsewhere, LOCKS)).toEqual([]);
  });

  it("may not have a wait count from what only those another event started have", () => {
    const starts: FlowDefinition["starts"] = [
      { event: "own_patch_marked", often: "anew" },
      { event: "own_patch_service_done", often: "anew" },
    ];
    const what: FlowStep = {
      id: "what",
      kind: "branch",
      paths: [{ when: [{ event: "own_patch_service_done" }], next: "hours" }],
      otherwise: "welcome",
    };
    const days = (until: Extract<FlowStep, { kind: "wait" }>["until"]): FlowStep[] => [
      what,
      message("welcome", "days"),
      { id: "days", kind: "wait", until, next: "nudge" },
      message("nudge", "end"),
      wait("hours", 1, "care"),
      message("care", "end"),
      end,
    ];
    const own = flow(days({ after: { step: "welcome" }, by: { days: 2 } }), { starts });
    expect(editProblems(own, flow(days({ after: "trigger", by: { days: 2 } }), { starts }), {})).toEqual([]);
    expect(editProblems(own, flow(days({ after: "visit", by: { days: 2 } }), { starts }), {})).toEqual([
      "days counts from what not everyone there has",
    ]);
  });

  it("may not take a locked step out", () => {
    const without = flow([booked, wait("two_days", 2, "nudge"), message("nudge", "end"), end]);
    expect(editProblems(was, without, LOCKS)).toEqual(["arrived is locked and missing"]);
  });

  it("may add a message ops wrote and no other, and give none that is there another text", () => {
    const adding = (template: string) => {
      const more = { ...message("more", "end"), template } as FlowStep;
      return flow([...was.steps.slice(0, 3), message("arrived", "more"), more, end]);
    };
    const own = "own_0123456789abcdef01234567";
    expect(editProblems(was, adding(own), {})).toEqual([]);
    expect(editProblems(was, adding("other_v1"), {})).toEqual(["more has words the flow did not have"]);
    for (const template of ["other_v1", own]) {
      const other = flow([{ ...booked, template }, ...was.steps.slice(1)]);
      expect(editProblems(was, other, {})).toEqual(["booked has words the flow did not have"]);
    }
  });

  it("may add a call that says nothing yet, and leave none that is there with nothing to say", () => {
    const ring = (said: object = {}) =>
      ({
        ...{ id: "ring", kind: "call", script: { en: "", hi: "" }, asks: [], tries: 3, hours_apart: 2 },
        ...{ hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: "end", next: "end", ...said },
      }) as FlowStep;
    const calling = (step: FlowStep) => flow([...was.steps.slice(0, 3), message("arrived", "ring"), step, end]);
    const script = { en: "Hello, is now a good time?", hi: "" };
    const asks = [{ key: "wants", name: "Wants a demo", type: "yes_no" }];
    expect(editProblems(was, calling(ring()), {})).toEqual([]);
    for (const said of [{ script }, { asks }]) {
      expect(editProblems(was, calling(ring(said)), {})).toEqual(["ring has words the flow did not have"]);
      expect(madeEditProblems(calling(ring(said)))).toContain("ring has words no one approved");
    }
    expect(editProblems(calling(ring({ script })), calling(ring()), {})).toEqual([
      "ring has words the flow did not have",
    ]);
    expect(madeEditProblems(calling(ring()))).not.toContain("ring has words no one approved");
  });

  it("may give a call the words approved for it, and no others", () => {
    const ring = {
      id: "ring",
      kind: "call",
      script: { en: "Hello {{1}}, is now a good time?", hi: "नमस्ते {{1}}, क्या अभी बात हो सकती है?" },
      asks: [{ key: "wants", name: "Wants a demo", type: "yes_no" }],
      tries: 3,
      hours_apart: 2,
      hours: { from: 10, to: 19 },
      longest: { days: 1 },
      if_none: "end",
      next: "end",
    } as const satisfies Extract<FlowStep, { kind: "call" }>;
    const calling = (step: object = {}) => flow([{ ...ring, ...step }, end]);
    const words = { script: { ...ring.script, en: "Hello {{1}}, a word?" }, asks: [] };
    const unheard = ["ring has words the flow did not have"];
    expect(editProblems(calling(), calling(words), {})).toEqual(unheard);
    expect(editProblems(calling(), calling(words), {}, new Map([["ring", [ring, words]]]))).toEqual([]);
    expect(editProblems(calling(), calling(words), {}, new Map([["other", [words]]]))).toEqual(unheard);
    expect(editProblems(calling(), calling({ ...words, asks: ring.asks }), {}, new Map([["ring", [words]]]))).toEqual(
      unheard,
    );
  });

  it("may not change what starts it, nor whom it is for", () => {
    const more = { starts: [{ event: "visit_moved", often: "anew" }], only_for: ["demo"] } as const;
    const changed = flow(was.steps, { starts: [...more.starts], only_for: [...more.only_for] });
    expect(editProblems(was, changed, {})).toEqual([
      "its starts may not be changed",
      "its only_for may not be changed",
    ]);
  });

  it("may change nothing while its locks cannot be read, and reads the same fields in any order as one", () => {
    expect(editProblems(was, was, null)).toEqual(["its locks cannot be read"]);
    const turned = was.steps.map((step) => Object.fromEntries(Object.entries(step).toReversed()) as FlowStep);
    expect(editProblems(was, flow(turned), LOCKS)).toEqual([]);
  });
});

it("may not wait with no longest where the version in force does not, nor give a path a name past its box", () => {
  const until = { events: ["demo_done" as const], longest: null, if_none: null };
  const waiting: FlowStep = { id: "ever", kind: "wait", until, next: "two_days" };
  const steps: FlowStep[] = [{ ...booked, next: "ever" }, waiting, ...was.steps.slice(1)];
  expect(editProblems(was, flow(steps), {})).toEqual(["ever waits with no longest"]);
  expect(editProblems(flow(steps), flow(steps), {})).toEqual([]);
  const aside = (name: string) => ({ ...was, asides: [{ id: "lost", name, next: "nudge", falls: [] }] });
  expect(editProblems(was, aside("L".repeat(60)), {})).toEqual([]);
  expect(editProblems(was, aside("L".repeat(61)), {})).toEqual(["lost has too long a name"]);
});

it("may not have two paths aside of one ID, as the second would hide what the first changes", () => {
  const aside = { id: "lost", name: "Lost", next: "end", falls: [] };
  const twice = flow(was.steps, { asides: [aside, aside] });
  expect(editProblems(was, twice, {})).toContain("two paths aside have one ID");
  expect(editProblems(was, flow(was.steps, { asides: [aside] }), {})).not.toContain("two paths aside have one ID");
});

it("may not name a path aside as everyone else's path is, nor give or lose the list of the flow's own fall-offs", () => {
  const aside = { id: "else", name: "Lost", next: "end", falls: [] };
  expect(editProblems(was, flow(was.steps, { asides: [aside] }), {})).toContain("a path aside may not be else");
  const [{ falls: _, ...without }, held] = [was, { ...was, falls: [] }];
  const refused = "its falls may not be brought or dropped";
  expect(editProblems(without, held, {})).toContain(refused);
  expect(editProblems(held, without, {})).toContain(refused);
  expect(editProblems(held, held, {})).not.toContain(refused);
});
