// Whoever is in a flow ops made comes to its end (src/policy/flow-place.ts), whatever way they take and whatever changes
// about them: many flows drawn at random, each one publishing accepts, and a run of each with time passing. The numbers
// drawn are the same each time.

import { describe, expect, it } from "vitest";
import { dueFromTheStart } from "../../../src/domain/flows/timed.ts";
import { addDays, indiaDate } from "../../../src/lib/india-time.ts";
import { endingAtCode, stepAfterMessage, walkedBy } from "../../../src/policy/flow-after-messages.ts";
import { unansweredIn, unansweredInMade } from "../../../src/policy/flow-answers.ts";
import { publishFaults } from "../../../src/policy/flow-checks.ts";
import { nightProblems } from "../../../src/policy/flow-daytime.ts";
import { editProblems, madeEditProblems, type CallsMaySay } from "../../../src/policy/flow-edits.ts";
import { isTimed, settle, waitsBefore, type Place } from "../../../src/policy/flow-place.ts";
import { dayOfStart } from "../../../src/policy/flow-starts.ts";
import { CAME_TO, type FlowFact, type RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { flowRead } from "../apps/ops/flow-reads.ts";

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
/** A message ops wrote, by the ID its words have. */
const OWN_WORDS = `own_${"a1".repeat(12)}`;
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
        return { id, kind: "message", template: OWN_WORDS, goes, late, next: next(index), ...off };
      }
    }
  });
  const told = fall("told");
  // Before them all, a wait for the visit that some start too late for, whose way out leads to what follows it.
  const eve = {
    ...{ id: "eve", kind: "wait", until: { before: "visit", by: by(), if_past: chance.of(["end", ...ids]) } },
    next: told.next,
  };
  const isForVisit = chance.is(0.3);
  const falls = isForVisit || chance.is(0.5) ? [told] : [];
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
    steps: [
      ...(isForVisit ? [eve] : []),
      ...steps,
      ...(hasAside ? [park] : []),
      { id: "end", kind: "end", outcome: "done" },
    ],
  };
}

const END = { id: "end", kind: "end", outcome: "done" };
const message = (id: string, next: string) => ({
  ...{ id, kind: "message", template: OWN_WORDS, goes: "from_reminder_hour", late: "any", next },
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

/** Whoever books within eight days goes another way than to the message the wait leads to. */
const BOOKED_LATE = [
  { id: "eve", kind: "wait", until: { before: "visit", by: { days: 8 }, if_past: "late" }, next: "told" },
  ...[wait("late", "trigger", 2, "end"), message("told", "end"), END],
];

/** Whoever left their number never comes to the wait for a visit, so publishing accepts it. */
const NO_VISIT = [
  {
    ...{ id: "which", kind: "branch", paths: [{ when: [{ event: "number_left" }], next: "rest" }] },
    otherwise: "eve",
  },
  { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "told" },
  ...[message("told", "end"), wait("rest", "trigger", 4, "end"), END],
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
    ...{ locks: {}, made: true, valueOf: () => null, approved: new Set([OWN_WORDS]), launches: new Set() },
    ...{
      standings: new Map(),
      callsToApprove: new Set(),
      callsOn: true,
      kinds: new Map(),
      times: new Map(),
      was: null,
    },
  });
  return faults.length === 0 ? flow : null;
}

const OURS = "ours";
/** The same steps after a message of ours that goes at once, where the release's flow may have them; null where refused. */
function afterOurs(definition: unknown): FlowDefinition | null {
  const parsed = FlowDefinition.safeParse(definition);
  const first = parsed.data?.steps[0];
  if (parsed.data === undefined || first === undefined) return null;
  const ours = (next: string) => ({ ...message(OURS, next), template: "visit_cancelled_v2" });
  const now = FlowDefinition.parse({ ...parsed.data, steps: [ours(first.id), ...parsed.data.steps] });
  const was = FlowDefinition.parse({
    ...{ starts: now.starts, only_for: [], leaves: [], falls: [] },
    steps: [ours("end"), END],
  });
  const locks = { [OURS]: "place" } as const;
  const calls: CallsMaySay = new Map(now.steps.flatMap((step) => (step.kind === "call" ? [[step.id, [step]]] : [])));
  if ([...editProblems(was, now, locks, calls), ...unansweredIn("moves", was, now), ...nightProblems(now)].length > 0)
    return null;
  const faults = publishFaults(now, {
    ...{ locks, made: false, valueOf: () => null, approved: new Set([OWN_WORDS, "visit_cancelled_v2"]) },
    ...{
      launches: new Set(),
      standings: new Map(),
      callsToApprove: new Set(),
      callsOn: true,
      kinds: new Map(),
      times: new Map(),
      was,
    },
  });
  return faults.length === 0 ? now : null;
}

/** What may be so of them one hour and not the next, for the first twenty days. */
const CHANGES: readonly FlowFact[] = ["demo_lost", "own_patch", "on_order", "booked_since"];

/** A release's flow, as the engine walks it from the step after a message that goes at once. */
function fromAfter(flow: FlowDefinition): FlowDefinition {
  const walked = walkedBy(new Map([[1, endingAtCode(flow)]]), { afterMessages: true }).get(1);
  if (walked === undefined) throw new Error("no version");
  return walked;
}

/**
 * Whether a message goes later than it may: once the visit it may go until is there, whatever leads to it, or on another
 * day than the wait's, asked where one wait for the visit alone leads to it, and no call may.
 */
function isPastItsTime(flow: Pick<FlowDefinition, "steps">, id: string, visit: Date | undefined, now: Date): boolean {
  const step = flow.steps.find((each) => each.id === id);
  if (step?.kind === "message" && step.late === "until_moment" && visit !== undefined && now >= visit) return true;
  const [wait, ...others] = waitsBefore(flow, id);
  if (step?.kind !== "message" || wait === undefined || others.length > 0 || visit === undefined) return false;
  if ("events" in wait.until || flow.steps.some(({ kind }) => kind === "call")) return false;
  const { by } = wait.until;
  const [from, side] = "before" in wait.until ? [wait.until.before, -1] : [wait.until.after, 1];
  if (from !== "visit") return false;
  if (step.late !== "same_day" || !("days" in by) || typeof by.days !== "number") return false;
  return indiaDate(now) !== addDays(indiaDate(visit), side * by.days);
}

/**
 * Where a run of a flow is a hundred and twenty days on, from its start or from the step after a message; null for one
 * that ended.
 */
function heldAt(flow: FlowDefinition, chance: Chance, after: string | null = null): string | null {
  const walked = after === null ? dueFromTheStart(flow) : fromAfter(flow);
  const placed = { ...walked, falls: walked.falls ?? [] };
  const event = flow.starts.at(0)?.event ?? "number_left";
  let visit: { readonly visit?: Date } =
    dayOfStart(event) === "visit" ? { visit: later(event === "demo_done" ? -3 : 24 * chance.upTo(8)) } : {};
  const facts = new Set<FlowFact>();
  const done = new Map<string, { readonly result: string; readonly at: Date }>();
  const waiting = new Set<string>();
  let wroteAt: Date | null = null;
  let place: Place = { step: null, left: null };
  const moves = new Chance(chance.upTo(1_000_000));
  if (after !== null) {
    done.set(after, { result: "sent", at: START });
    place = { step: stepAfterMessage(flow, after), left: null };
    // Nothing to do after it: no run is begun.
    if (place.step === null) return null;
  }
  for (let hour = 0; hour <= 24 * 120; hour += 6) {
    const now = later(hour);
    if (hour < 24 * 20) {
      if (chance.is(0.04)) wroteAt = later(hour - 1);
      // Moved, sooner or later than it was.
      if (visit.visit !== undefined && moves.is(0.03)) visit = { visit: later(hour + 12 * moves.upTo(12)) };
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
      if (done.has(id)) return `${id} twice`;
      if (isPastItsTime(placed, id, visit.visit, now)) return `${id} past its own time`;
      if (kind === "call") waiting.add(id);
      else done.set(id, { result: "sent", at: now });
    }
  }
  return `${String(place.step)}, left ${String(place.left)}, by ${event}`;
}

describe("a flow that publishing accepts", () => {
  it.each([
    ["one ops made", null, accepted],
    ["steps after a message of ours that goes at once", OURS, afterOurs],
  ] as const)(
    "brings whoever is in it to its end: %s",
    (_, after, mayBe) => {
      let flows = 0;
      const held: string[] = [];
      for (let seed = 1; flows < 2000; seed += 1) {
        const chance = new Chance(seed * 7919);
        const flow = mayBe(drawn(chance));
        if (flow === null) continue;
        flows += 1;
        for (let turn = 0; turn < 4; turn += 1) {
          const at = heldAt(flow, chance, after);
          if (at !== null) held.push(`${String(seed)}: ${at}\n${JSON.stringify(flow)}`);
        }
      }
      expect(held).toEqual([]);
    },
    30_000,
  );

  it.each([
    ["by a way round the message a wait counts from", "number_left", ROUND, null],
    ["by a reply that takes them back to such a wait at every look", "number_left", LATER, "wait"],
    ["by a way out to a message whose own wait has no time for them", "number_left", ROUND, "last"],
    ["by a way out to a message whose wait's time had gone by as they started", "visit_booked", BOOKED_LATE, "told"],
    ["by a way out to a message whose wait is for a visit they do not have", "number_left", NO_VISIT, "told"],
  ])("and so does one drawn by hand, %s", (_, event, steps, next) => {
    const flow = accepted({
      ...{ starts: [{ event, often: "every_time" }], only_for: [], leaves: [], steps },
      falls: next === null ? [] : [{ id: "out", happens: "replied", next }],
    });
    if (flow === null) throw new Error("refused");
    const held = Array.from({ length: 200 }, (_each, seed) => heldAt(flow, new Chance(seed * 7919)));
    expect(held.filter((at) => at !== null)).toEqual([]);
  });

  it.each(["tryon", "waitlist", "booking", "site", "recall", "moves", "referrals", "day"])(
    "and so do steps after each message of %s that goes at once, by a way round one and by a reply",
    (id) => {
      const { definition } = flowRead(id);
      const atOnce = definition.steps.flatMap((step) =>
        step.kind === "message" && !isTimed(endingAtCode(definition), step.id) ? [step.id] : [],
      );
      expect(atOnce).not.toEqual([]);
      for (const after of atOnce) {
        const steps = definition.steps.flatMap((step): object[] =>
          step.id === after && step.kind === "message"
            ? [{ ...step, next: "day" }, ...ROUND.slice(0, -2), message("last", step.next)]
            : [step],
        );
        for (const more of [[], [{ id: "out", happens: "replied", next: "wait" }]]) {
          const now = FlowDefinition.parse({ ...definition, steps, falls: [...(definition.falls ?? []), ...more] });
          expect(editProblems(definition, now, {})).toEqual([]);
          const held = Array.from({ length: 50 }, (_, seed) => heldAt(now, new Chance(seed * 7919), after));
          expect(held.filter((at) => at !== null)).toEqual([]);
        }
      }
    },
  );

  // The wait was over at midnight, and the message waits for six in the evening. The visit was moved meanwhile.
  it.each([
    ["on that day only", "same_day", "tomorrow", 24, null],
    ["on that day only", "same_day", "earlier that day", 3, null],
    ["until the visit", "until_moment", "tomorrow", 24, "told"],
    ["until the visit", "until_moment", "earlier that day", 3, null],
    ["however late", "any", "earlier that day", 3, "told"],
  ])("holds a message sent %s (%s) to that once the visit is moved to %s", (_, late, _to, hours, goes) => {
    for (const past of [{}, { if_past: "end" }]) {
      const eve = { id: "eve", kind: "wait", until: { before: "visit", by: { days: 3 }, ...past }, next: "told" };
      const flow = accepted({
        ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [], falls: [] },
        steps: [eve, { ...message("told", "end"), late }, END],
      });
      if (flow === null) throw new Error("refused");
      const run: RunNow = {
        ...{ event: "visit_booked", since: later(-24), enteredAt: later(-24), wroteAt: null, facts: new Set() },
        ...{ moments: { trigger: later(-24), visit: later(hours) }, done: new Map(), waiting: new Set() },
        ...{ answers: new Map(), sentAt: () => null, gone: () => false },
      };
      const walked = dueFromTheStart(flow);
      const place = { step: "told", left: null };
      const reached = settle({ ...walked, falls: [] }, run, place, { now: later(7), valueOf: () => null });
      expect({ goes: reached.open?.step.id ?? null, ended: reached.ended !== null }).toEqual({
        ...{ goes, ended: goes === null },
      });
    }
  });

  it.each([
    ["before the visit", "until_moment", 1, "told"],
    ["the day after it", "until_moment", 24, null],
    ["the day after it", "any", 24, "told"],
  ])("answers one booked too late for the wait who replies %s, as late as it may go (%s)", (_, late, hour, goes) => {
    const eve = { id: "eve", kind: "wait", until: { before: "visit", by: { hours: 24 }, if_past: "late" } };
    const flow = accepted({
      ...{ starts: [{ event: "visit_booked", often: "every_time" }], only_for: [], leaves: [] },
      falls: [{ id: "out", happens: "replied", next: "told" }],
      steps: [{ ...eve, next: "told" }, wait("late", "trigger", 3, "end"), { ...message("told", "end"), late }, END],
    });
    if (flow === null) throw new Error("refused");
    const run: RunNow = {
      ...{ event: "visit_booked", since: START, enteredAt: START, wroteAt: later(hour), facts: new Set() },
      ...{ moments: { trigger: START, visit: later(5) }, done: new Map(), waiting: new Set() },
      ...{ answers: new Map(), sentAt: () => null, gone: () => false },
    };
    const walked = { ...dueFromTheStart(flow), falls: flow.falls ?? [] };
    const reached = settle(walked, run, { step: "late", left: null }, { now: later(hour + 1), valueOf: () => null });
    expect(reached.open?.step.id ?? null).toBe(goes);
    if (goes === null) expect(reached.ended).not.toBeNull();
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
    // After a message of ours too, where nobody's start brings a visit.
    const [left] = flow.starts;
    expect(afterOurs({ ...flow, starts: [left] })).toBeNull();
    expect(afterOurs({ ...flow, starts: [left], steps })).not.toBeNull();
  });
});
