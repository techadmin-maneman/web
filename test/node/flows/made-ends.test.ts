// Whoever is in a flow ops made comes to its end (src/policy/flow-place.ts), whatever way they take and whatever changes
// about them: many flows drawn at random, each one publishing accepts, and a run of each with time passing. The numbers
// drawn are the same each time.

import { describe, expect, it } from "vitest";
import { dueFromTheStart } from "../../../src/domain/flows/timed.ts";
import { unansweredInMade } from "../../../src/policy/flow-answers.ts";
import { publishFaults } from "../../../src/policy/flow-checks.ts";
import { nightProblems } from "../../../src/policy/flow-daytime.ts";
import { madeEditProblems, type CallsMaySay } from "../../../src/policy/flow-edits.ts";
import { settle, type Place } from "../../../src/policy/flow-place.ts";
import { dayOfStart } from "../../../src/policy/flow-starts.ts";
import { CAME_TO, type FlowFact, type RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";

const HOUR_MS = 3_600_000;
/** Tuesday 3 March 2026, 11 am in India. */
const START = new Date("2026-03-03T05:30:00.000Z");
const later = (hours: number) => new Date(START.getTime() + hours * HOUR_MS);

/** Numbers from 0 to 1, the same ones for the same seed. */
function numbersFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7f_ff_ff_ff;
    return ((state >> 8) & 0x7f_ff_ff) / 0x7f_ff_ff;
  };
}

/** What is chosen by chance. */
class Chance {
  readonly number: () => number;
  constructor(seed: number) {
    this.number = numbersFrom(seed);
  }
  is(share: number): boolean {
    return this.number() < share;
  }
  upTo(most: number): number {
    return 1 + Math.floor(this.number() * most);
  }
  of<T>(some: readonly [T, ...T[]]): T {
    return some[Math.floor(this.number() * some.length)] ?? some[0];
  }
}

const EVENTS = ["number_left", "messaged_us", "visit_booked", "demo_done", "friend_fitted", "visit_cancelled"] as const;
const FALLS_BY = ["replied", "next_visit_booked", "demo_lost"] as const;
type Kind = "wait" | "branch" | "call" | "message";

/** One flow, each step leading to a later one or the end, as ops may draw it. */
function drawn(chance: Chance): unknown {
  const ids = Array.from({ length: 1 + chance.upTo(6) }, (_, index) => `s${String(index)}`);
  const kinds = ids.map((): Kind =>
    chance.of(["wait", "wait", "wait", "branch", "branch", "message", "message", "call"]),
  );
  const event = chance.of(EVENTS);
  const next = (index: number): string => {
    const after = ids.slice(index + 1);
    return chance.is(0.7) ? (after[0] ?? "end") : chance.of(["end", ...after]);
  };
  const by = () => (chance.is(0.6) ? { days: chance.upTo(4) } : { hours: chance.upTo(30) });
  const until = (index: number) => {
    const [first, ...rest] = ids.slice(0, index).filter((_, at) => kinds[at] === "message" || kinds[at] === "call");
    const past = chance.is(0.2) ? { if_past: next(index) } : {};
    if (chance.is(0.2)) return { before: "visit", by: by(), ...past };
    if (chance.is(0.15)) return { after: "visit", by: by(), ...past };
    if (first !== undefined && chance.is(0.5)) return { after: { step: chance.of([first, ...rest]) }, by: by() };
    return { after: "trigger", by: by(), ...past };
  };
  const asked = (index: number) => {
    const read = ids.slice(0, index).flatMap((step, at) => {
      if (kinds[at] === "message") return [{ step, result: chance.of(["sent", "not_sent", "replied"]) }];
      return kinds[at] === "call" ? [{ step, result: chance.of(["no_answer", "done", "failed"]) }] : [];
    });
    return chance.of<object>([{ fact: "own_patch" }, { not: "on_order" }, { event }, ...read]);
  };
  const fall = (id: string) => ({ id, happens: chance.of(FALLS_BY), next: chance.of(["end", ...ids]) });
  const steps = ids.map((id, index) => {
    const off = chance.is(0.15) ? { off: true } : {};
    switch (kinds[index] ?? "message") {
      case "wait":
        return { id, kind: "wait", until: until(index), next: next(index) };
      case "branch": {
        const falls = chance.is(0.15) ? { falls: [fall(`f${id}`)] } : {};
        return {
          id,
          kind: "branch",
          paths: [{ when: [asked(index)], next: next(index), ...falls }],
          otherwise: next(index),
        };
      }
      case "call":
        return {
          ...{ id, kind: "call", script: { en: "Hello", hi: "" }, asks: [], tries: 1, hours_apart: 1 },
          ...{ hours: { from: 10, to: 19 }, longest: { days: 1 }, if_none: next(index), next: next(index), ...off },
        };
      case "message": {
        const late = chance.of(["any", "same_day", "until_next_wait", "until_moment", { hours: 2 }]);
        const goes = chance.of(["any_time", "from_reminder_hour"]);
        return { id, kind: "message", template: "own_x", goes, late, next: next(index), ...off };
      }
    }
  });
  const falls = chance.is(0.5) ? [fall("told")] : [];
  // A path aside, for one whose demo is lost, with the way back once it is put right.
  const park = {
    id: "park",
    kind: "wait",
    until: { after: "trigger", by: { days: 9 } },
    next: chance.of(["end", ...ids]),
  };
  const back = chance.is(0.6) ? { falls: [{ id: "right", happens: "demo_put_right", back: true }] } : {};
  const aside = { asides: [{ id: "lost_path", name: "Lost", next: "park", ...back }] };
  const lost = { id: "lost", happens: "demo_lost", next: "park" };
  const hasAside = chance.is(0.3);
  return {
    starts: [{ event, often: "every_time" }],
    ...{ only_for: [], leaves: [] },
    falls: hasAside ? [...falls, lost] : falls,
    ...(hasAside ? aside : {}),
    steps: [...steps, ...(hasAside ? [park] : []), { id: "end", kind: "end", outcome: "done" }],
  };
}

const END = { id: "end", kind: "end", outcome: "done" };
const message = (id: string, next: string) => ({
  ...{ id, kind: "message", template: "own_x", goes: "from_reminder_hour", late: "any", next },
});
const wait = (id: string, after: unknown, days: number, next: string) => ({
  ...{ id, kind: "wait", until: { after, by: { days } }, next },
});
const OWN = {
  ...{ id: "own", kind: "branch", paths: [{ when: [{ fact: "own_patch" }], next: "first" }], otherwise: "wait" },
};
/** Whoever does not wear their own hair patch goes round the first message, which the wait counts from. */
const ROUND = [
  ...[wait("day", "trigger", 3, "own"), OWN, message("first", "wait"), wait("wait", { step: "first" }, 1, "last")],
  ...[message("last", "end"), END],
];
const LATER = [
  ...[OWN, message("first", "wait"), wait("wait", { step: "first" }, 1, "week")],
  ...[wait("week", { step: "first" }, 7, "end"), END],
];

/** The flow, where it may be published; null for one refused. */
function accepted(definition: unknown): FlowDefinition | null {
  const parsed = FlowDefinition.safeParse(definition);
  if (!parsed.success) return null;
  const flow = parsed.data;
  const calls: CallsMaySay = new Map(flow.steps.flatMap((step) => (step.kind === "call" ? [[step.id, [step]]] : [])));
  const refused = [...madeEditProblems(flow, null, calls), ...unansweredInMade(flow), ...nightProblems(flow)];
  if (refused.length > 0) return null;
  const faults = publishFaults(flow, {
    ...{ locks: {}, made: true, valueOf: () => null, approved: new Set(["own_x"]), launches: new Set() },
    ...{ standings: new Map(), callsToApprove: new Set(), callsOn: true, times: new Map(), was: null },
  });
  return faults.length === 0 ? flow : null;
}

/** What may be so of them one hour and not the next, for the first twenty days. */
const CHANGES: readonly FlowFact[] = ["demo_lost", "own_patch", "on_order", "booked_since"];

/** Where a run of a flow is a hundred and twenty days on; null for one that ended. */
function heldAt(flow: FlowDefinition, chance: Chance): string | null {
  const walked = dueFromTheStart(flow);
  const placed = { ...walked, falls: walked.falls ?? [] };
  const event = flow.starts.at(0)?.event ?? "number_left";
  const visit = dayOfStart(event) === "visit" ? { visit: later(event === "demo_done" ? -3 : 24 * chance.upTo(8)) } : {};
  const facts = new Set<FlowFact>();
  const done = new Map<string, { readonly result: string; readonly at: Date }>();
  const waiting = new Set<string>();
  let wroteAt: Date | null = null;
  let place: Place = { step: null, left: null };
  for (let hour = 0; hour <= 24 * 120; hour += 6) {
    const now = later(hour);
    if (hour < 24 * 20) {
      if (chance.is(0.04)) wroteAt = later(hour - 1);
      for (const fact of CHANGES) if (chance.is(0.03) && !facts.delete(fact)) facts.add(fact);
    }
    for (const step of waiting)
      done.set(step, { result: chance.of(["no_answer", "done", "failed", "nothing_came"]), at: later(hour - 1) });
    waiting.clear();
    for (let look = 0; ; look += 1) {
      if (look > 40) return `for ever round ${String(place.step)}`;
      const run: RunNow = {
        ...{ event, moments: { trigger: START, ...visit }, since: START, facts, done, waiting, answers: new Map() },
        ...{ sentAt: () => null, gone: () => false, wroteAt, enteredAt: START },
      };
      const reached = settle(placed, run, place, { now, valueOf: () => null });
      for (const { id } of reached.passed) done.set(id, { result: "not_sent", at: now });
      for (const id of reached.cameTo) done.set(id, { result: CAME_TO, at: now });
      if (reached.ended !== null) return null;
      place = { step: reached.step, left: reached.left };
      if (reached.open === null) break;
      const { id, kind } = reached.open.step;
      if (kind === "call") waiting.add(id);
      else done.set(id, { result: "sent", at: now });
    }
  }
  return `${String(place.step)}, left ${String(place.left)}, by ${event}`;
}

describe("a flow ops made that publishing accepts", () => {
  it("brings whoever is in it to its end", () => {
    let flows = 0;
    const held: string[] = [];
    for (let seed = 1; flows < 2000; seed += 1) {
      const chance = new Chance(seed * 7919);
      const flow = accepted(drawn(chance));
      if (flow === null) continue;
      flows += 1;
      for (let turn = 0; turn < 4; turn += 1) {
        const at = heldAt(flow, chance);
        if (at !== null) held.push(`${String(seed)}: ${at}\n${JSON.stringify(flow)}`);
      }
    }
    expect(held).toEqual([]);
  }, 30_000);

  it.each([
    ["by a way round the message a wait counts from", ROUND, []],
    ["by a reply that takes them back to such a wait at every look", LATER, [{ happens: "replied", next: "wait" }]],
    ["by a way out to a message whose own wait has no time for them", ROUND, [{ happens: "replied", next: "last" }]],
  ])("and so does one drawn by hand, %s", (_, steps, falls) => {
    const flow = accepted({
      ...{ starts: [{ event: "number_left", often: "every_time" }], only_for: [], leaves: [], steps },
      falls: falls.map((fall, index) => ({ id: `out${String(index)}`, ...fall })),
    });
    if (flow === null) throw new Error("refused");
    const held = Array.from({ length: 200 }, (_each, seed) => heldAt(flow, new Chance(seed * 7919)));
    expect(held.filter((at) => at !== null)).toEqual([]);
  });

  it("but not one whose way out leads whoever has no visit to a wait for it", () => {
    const branch = (id: string, yes: object, otherwise: string) => ({ id, kind: "branch", paths: [yes], otherwise });
    const when = [{ event: "number_left" }];
    const out = { id: "wrote", happens: "replied", next: "eve" };
    const flow = {
      starts: ["number_left", "visit_booked"].map((event) => ({ event, often: "every_time" })),
      ...{ only_for: [], leaves: [], falls: [] },
      steps: [
        branch("which", { when, next: "rest" }, "eve"),
        { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "told" },
        message("told", "again"),
        branch("again", { when, next: "rest", falls: [out] }, "end"),
        wait("rest", "trigger", 4, "end"),
        END,
      ],
    };
    expect(accepted(flow)).toBeNull();
    const outToTheEnd = { ...out, next: "end" };
    const steps = flow.steps.map((step) =>
      step.id === "again" ? branch("again", { when, next: "rest", falls: [outToTheEnd] }, "end") : step,
    );
    expect(accepted({ ...flow, steps })).not.toBeNull();
  });
});
