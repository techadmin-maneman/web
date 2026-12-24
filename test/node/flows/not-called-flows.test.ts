// What someone a call was not made to is sent, held over flows made at random from a seed: the engine
// (src/policy/flow-place.ts) beside a walk that knows only what a check of a call does. A check that reads such a call
// sends them by a path that is theirs, and else ends their run; one that reads a call still to be made waits for it; and
// whoever was rung goes by every check as anyone does (docs/decisions/0446-who-may-be-called.md).

import { expect, it } from "vitest";
import { settle, type Place } from "../../../src/policy/flow-place.ts";
import type { RunNow } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition, problemsOf, reachedFrom, type FlowStep } from "../../../src/policy/flows.ts";

const LEFT = new Date("2026-03-03T06:00:00.000Z");
const day = (days: number) => new Date(LEFT.getTime() + days * 86_400_000);
const FLOWS = 600;
const LAST_DAY = 7;

/** Numbers from 0 up to 1, the same for the same seed. */
function numbersFrom(seed: number) {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const pick = <Item>(items: readonly [Item, ...Item[]]): Item => items[Math.floor(next() * items.length)] ?? items[0];
  return { next, pick };
}
type Numbers = ReturnType<typeof numbersFrom>;

/** Steps that each lead further on: a call or two, waits, messages, and checks of the calls or of their own patch. */
function stepsFrom({ next, pick }: Numbers): object[] {
  const ids = Array.from({ length: 6 + Math.floor(next() * 4) }, (_, at) => `s${String(at)}`);
  const second = pick([0, 0, 2, 3]);
  const onwards = (at: number) => pick(["end", ...ids.slice(at + 1, at + 5), ...ids.slice(at + 1, at + 5)]);
  const made = ids.map((id, at) => {
    const leads = { id, next: onwards(at) };
    if (at === 0 || at === second) {
      const how = { script: { en: "Hello", hi: "" }, asks: [], tries: 1, hours_apart: 1, hours: { from: 10, to: 19 } };
      return { ...leads, ...how, kind: "call", longest: { days: 1 }, if_none: onwards(at) };
    }
    const kind = next();
    if (kind < 0.25)
      return { ...leads, kind: "wait", until: { after: "trigger", by: { days: pick([1, 2, 3, 4, 5]) } } };
    if (kind < 0.55) return { ...leads, kind: "message", template: "first_check_in_v1", goes: "any_time", late: "any" };
    const call = second > 0 && second < at ? pick(["s0", ids[second] ?? "s0"]) : "s0";
    const asks = () =>
      pick<object>([
        { fact: "own_patch" },
        ...["not_called", "not_called", "no_answer", "done"].map((result) => ({ step: call, result })),
      ]);
    const paths = Array.from({ length: pick([1, 1, 2]) }, () => ({ when: [asks()], next: onwards(at) }));
    return { id, kind: "branch", paths, otherwise: onwards(at) };
  });
  return [...made, { id: "end", kind: "end", outcome: "done" }];
}

/** Those steps that something leads to, each check asking of the first call in place of one that is not before it. */
function joined(steps: readonly FlowStep[]): FlowStep[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const led = reachedFrom(byId, "s0");
  return steps
    .filter(({ id }) => id === "s0" || led.has(id))
    .map((step) => {
      if (step.kind !== "branch") return step;
      const asked = (call: string) => (reachedFrom(byId, call).has(step.id) ? call : "s0");
      const paths = step.paths.map((path) => ({
        ...path,
        when: path.when.map((each) => ("step" in each ? { ...each, step: asked(each.step) } : each)),
      }));
      return { ...step, paths };
    });
}

interface Person {
  readonly results: Map<string, string>;
  readonly waiting: Set<string>;
  readonly hasOwnPatch: boolean;
}

/** Where someone stands on a day, by the rule alone: at a step, or at none once their run is over. */
function walk(steps: readonly FlowStep[], from: string, { results, waiting, hasOwnPatch }: Person, today: number) {
  let step = steps.find(({ id }) => id === from);
  while (step !== undefined && step.kind !== "end") {
    if (waiting.has(step.id)) return step.id;
    let to: string;
    if (step.kind === "wait") {
      const { until } = step;
      const by = "by" in until && "days" in until.by ? Number(until.by.days) : 0;
      if (by > today) return step.id;
      to = step.next;
    } else if (step.kind === "branch") {
      const read = step.paths.flatMap(({ when }) => when.flatMap((each) => ("step" in each ? each.step : [])));
      if (read.some((call) => waiting.has(call))) return step.id;
      const path = step.paths.find(({ when }) =>
        when.some((each) =>
          "result" in each ? results.get(each.step) === each.result : "fact" in each && hasOwnPatch,
        ),
      );
      if (path === undefined && read.some((call) => results.get(call) === "not_called")) return null;
      to = path?.next ?? step.otherwise;
    } else {
      if (!results.has(step.id)) return step.id;
      to = step.next;
    }
    step = steps.find(({ id }) => id === to);
  }
  return null;
}

const runOf = ({ results, waiting, hasOwnPatch }: Person, wroteAt: Date | null = null): RunNow => ({
  event: "number_left",
  moments: { trigger: LEFT },
  since: null,
  facts: new Set(hasOwnPatch ? ["own_patch"] : []),
  done: new Map([...results].map(([step, result]) => [step, { result, at: LEFT }])),
  waiting,
  answers: new Map(),
  sentAt: () => null,
  gone: () => false,
  wroteAt,
  enteredAt: LEFT,
});

const VALID = Array.from({ length: FLOWS }, (_, seed) => {
  const numbers = numbersFrom(seed);
  const shape = { only_for: [], leaves: [], falls: [], steps: stepsFrom(numbers) };
  const given = FlowDefinition.parse({ starts: [{ event: "number_left", often: "once_a_person" }], ...shape });
  const flow = { ...given, steps: joined(given.steps) };
  return { seed, numbers, flow };
}).filter(({ flow }) => problemsOf(flow).length === 0);

/** Takes someone through a flow day by day, each look held to the walk; what their calls came to, and all they were sent. */
function follow({ seed, flow, numbers }: (typeof VALID)[number], came: readonly [string, ...string[]]) {
  const { steps } = flow;
  const them: Person = { results: new Map(), waiting: new Set(), hasOwnPatch: numbers.next() < 0.3 };
  let place: Place = { step: null, left: null };
  let from = steps[0]?.id ?? "";
  for (let today = 0; today <= LAST_DAY; today += 1) {
    for (const call of them.waiting) them.results.set(call, numbers.pick(came));
    them.waiting.clear();
    for (;;) {
      const at = { now: day(today), valueOf: () => null };
      const reached = settle({ ...flow, falls: [] }, runOf(them), place, at);
      expect(reached.step, `flow ${String(seed)}, day ${String(today)}`).toBe(walk(steps, from, them, today));
      if (reached.step === null) return them.results;
      place = { step: reached.step, left: null };
      from = reached.step;
      if (reached.open === null) break;
      if (reached.open.step.kind === "message") them.results.set(from, "sent");
      else them.waiting.add(from);
    }
  }
  return them.results;
}

it("makes flows enough, with calls not made and checks that read them", () => {
  expect(VALID.length).toBeGreaterThan(FLOWS / 2);
  const read = VALID.filter(({ flow }) =>
    flow.steps.some((step) => step.kind === "branch" && JSON.stringify(step).includes('"step"')),
  );
  expect(read.length).toBeGreaterThan(FLOWS / 8);
});

it("takes one never called past a check of the call by a path that is theirs alone", () => {
  for (const made of VALID) follow(made, ["not_called"]);
});

it("holds the same where one call was made and another not", () => {
  for (const made of VALID) follow(made, ["not_called", "no_answer", "done"]);
});

it("takes one who was rung by every check as before there were calls not made", () => {
  for (const made of VALID) follow(made, ["no_answer", "done", "failed"]);
});

it("holds one a reply takes to a check of a call still to be made, until it is known", () => {
  for (const { seed, flow, numbers } of VALID) {
    const { steps } = flow;
    const [first, ...others] = steps.slice(0, -1).map(({ id }) => id);
    const to = numbers.pick([others[0] ?? "end", ...others]);
    const them: Person = { results: new Map(), waiting: new Set([first ?? ""]), hasOwnPatch: false };
    const falls = [{ id: "reply", happens: "replied" as const, next: to }];
    const at = { now: day(1), valueOf: () => null };
    const place = { step: first ?? null, left: null };
    const fell = settle({ ...flow, falls }, runOf(them, day(0.5)), place, at);
    expect(fell.step, `flow ${String(seed)}, a reply to ${to}`).toBe(walk(steps, to, them, 1));
    // At a message the checks above it are asked again, so what follows is held only from a check or a wait.
    const stood = steps.find(({ id }) => id === fell.step)?.kind;
    if (fell.step === null || (stood !== "branch" && stood !== "wait")) continue;
    them.waiting.clear();
    them.results.set(first ?? "", "not_called");
    const then = settle({ ...flow, falls: [] }, runOf(them), fell, at);
    expect(then.step, `flow ${String(seed)}, then not called`).toBe(walk(steps, fell.step, them, 1));
  }
});
