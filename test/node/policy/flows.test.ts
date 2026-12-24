// What makes a flow's steps whole, and which may be published (src/policy/flows.ts).

import { describe, expect, it } from "vitest";
import { linksOf, swappedWaits, swappedWords } from "../../../src/policy/flow-lengths.ts";
import { FlowDefinition, problemsOf, publishProblems, type FlowStep } from "../../../src/policy/flows.ts";

const END: FlowStep = { id: "end", kind: "end", outcome: "done" };
const message = (id: string, next: string): FlowStep => ({
  id,
  kind: "message",
  template: "fit_nudge_v1",
  goes: "any_time",
  late: "any",
  next,
});
const wait = (id: string, next: string): FlowStep => ({
  id,
  kind: "wait",
  until: { after: "trigger", by: { days: 2 } },
  next,
});

const flow = (...steps: FlowStep[]): FlowDefinition =>
  FlowDefinition.parse({
    starts: [{ event: "number_left", often: "once_a_person" }],
    only_for: [],
    leaves: [],
    steps,
  });

/** A call to someone who left their number, which asks for a day, then a message to whoever could not be reached. */
const WITH_A_CALL: FlowDefinition = {
  ...flow(
    {
      id: "call",
      kind: "call",
      script: { en: "Hello, this is Mane Man.", hi: "नमस्ते, Mane Man से बात कर रहे हैं।" },
      asks: [
        { key: "wants_demo", name: "Wants a demo", type: "yes_no" },
        { key: "day", name: "Day", type: "day" },
        { key: "wears", name: "Wears now", type: "one_of", options: ["Nothing", "A hair patch"] },
      ],
      tries: 3,
      hours_apart: 2,
      hours: { from: 10, to: 19 },
      longest: { days: 1 },
      if_none: "sorry",
      next: "answer",
    },
    {
      id: "answer",
      kind: "branch",
      paths: [
        { when: [{ step: "call", answer: "wants_demo", is: true }], next: "end" },
        { when: [{ step: "call", answer: "wears", is: "A hair patch" }], next: "end" },
        { when: [{ step: "call", answer: "day", known: true }], next: "end" },
        { when: [{ step: "call", result: "no_answer" }], next: "sorry" },
      ],
      otherwise: "end",
    },
    message("sorry", "end"),
    END,
  ),
  falls: [],
};

describe("a flow's steps", () => {
  it("are whole when each leads on to an end", () => {
    expect(problemsOf(flow(message("hello", "pause"), wait("pause", "again"), message("again", "end"), END))).toEqual(
      [],
    );
  });

  it("are refused where one leads to a step that is not there", () => {
    expect(problemsOf(flow(message("hello", "gone"), wait("pause", "end"), END))).toContain(
      "hello leads to gone, which is missing",
    );
  });

  it("are refused where they go round for ever", () => {
    expect(problemsOf(flow(message("hello", "pause"), wait("pause", "hello")))).toEqual([
      "hello leads back to itself",
      "pause leads back to itself",
    ]);
  });

  it("are refused where nothing leads to one", () => {
    expect(problemsOf(flow(message("hello", "end"), message("alone", "end"), END))).toEqual(["nothing leads to alone"]);
  });

  it("are refused where two have one ID", () => {
    expect(problemsOf(flow(message("hello", "end"), END, END))).toEqual(["two steps have one ID"]);
  });

  it("are refused where a locked one is missing", () => {
    expect(problemsOf(flow(message("hello", "end"), END), { receipt: "all" })).toEqual([
      "receipt is locked and missing",
    ]);
  });

  it("are refused where a wait for an event says how long and not what then", () => {
    const until = { events: ["payment_made" as const], longest: { days: 3 }, if_none: null };
    expect(problemsOf(flow({ id: "paid", kind: "wait", until, next: "end" }, END))).toEqual([
      "paid says only one of how long and what then",
    ]);
  });

  it("are refused where a wait counts from a step after it", () => {
    const early: FlowStep = {
      id: "pause",
      kind: "wait",
      until: { after: { step: "hello" }, by: { days: 2 } },
      next: "hello",
    };
    expect(problemsOf(flow(early, message("hello", "end"), END))).toEqual(["pause counts from hello, not before it"]);
  });

  it("are refused where one event starts the flow twice", () => {
    const whole = flow(message("hello", "end"), END);
    const twice = [...whole.starts, { event: "number_left" as const, often: "every_time" as const }];
    expect(problemsOf({ ...whole, starts: twice })).toEqual(["one event starts it twice"]);
  });
});

it("lets a call have a name of its own, neither blank nor past its box", () => {
  const named = (name?: string) => {
    const steps = WITH_A_CALL.steps.map((step) =>
      step.kind === "call" && name !== undefined ? { ...step, name } : step,
    );
    return FlowDefinition.safeParse({ ...WITH_A_CALL, steps }).success;
  };
  expect([named(), named("First call"), named("x".repeat(60))]).toEqual([true, true, true]);
  expect([named("  "), named("x".repeat(61)), named("First\u202Ellac")]).toEqual([false, false, false]);
});

describe("a branch", () => {
  const asks = (when: Extract<FlowStep, { kind: "branch" }>["paths"][number]["when"]) =>
    problemsOf(
      flow(
        message("hello", "ask"),
        { id: "ask", kind: "branch", paths: [{ when, next: "later" }], otherwise: "later" },
        message("later", "end"),
        END,
      ),
    );

  it("reads the result of a step before it", () => {
    expect(asks([{ step: "hello", result: "not_sent" }])).toEqual([]);
  });

  it("is refused where the step comes after it", () => {
    expect(asks([{ step: "later", result: "sent" }])).toEqual(["ask reads later, not before it"]);
  });

  it("is refused where the step cannot come to that result", () => {
    expect(asks([{ step: "hello", result: "voicemail" }])).toEqual(["ask reads voicemail, no result of hello"]);
  });

  it("is refused where the step does not ask for that answer", () => {
    expect(asks([{ step: "hello", answer: "day", known: true }])).toEqual(["ask reads day, which hello does not ask"]);
  });
});

describe("a question of a branch or of a message held back", () => {
  type Held = NonNullable<Extract<FlowStep, { kind: "message" }>["unless"]>;
  const held = (unless: Held) =>
    flow(message("hello", "again"), { ...message("again", "end"), unless } as FlowStep, END);

  it("may ask that a fact is not so, and whether a message has just gone, itself among them", () => {
    const asks = held([{ not: "agreed_to_launches" }, { sent: ["hello", "again"], within: { hours: 4 } }]);
    expect(problemsOf(asks)).toEqual([]);
  });

  it("is refused where it asks if a step was sent that is missing, or sends nothing", () => {
    expect(problemsOf(held([{ sent: ["hello", "gone"], within: { days: 1 } }]))).toEqual([
      "again asks if gone was sent, which is no message here",
    ]);
    expect(problemsOf(held([{ sent: ["end"], within: { days: 1 } }]))).toEqual([
      "again asks if end was sent, which is no message here",
    ]);
  });

  it("is held to the same rules on a message as on a branch", () => {
    expect(problemsOf(held([{ step: "hello", result: "voicemail" }]))).toEqual([
      "again reads voicemail, no result of hello",
    ]);
  });

  it("gives the settings its lengths link to", () => {
    const within = { hours: { setting: "move_proposal_hours" } };
    expect(linksOf(held([{ sent: ["hello"], within }]))).toEqual([{ setting: "move_proposal_hours" }]);
  });
});

describe("what can never come about in a flow", () => {
  const LEFT = { paths: [{ when: [{ event: "number_left" }], next: "end" }], otherwise: "end" };
  const asks = { id: "ask", kind: "branch", ...LEFT } as FlowStep;
  const asksAfterBooking = { ...asks, paths: [{ when: [{ event: "visit_booked" }], next: "end" }] } as FlowStep;
  const booked = { events: ["visit_booked"], longest: null, if_none: null };
  const late = (step: FlowStep, until: string) => ({ ...step, late: until }) as FlowStep;

  it("is refused where a branch asks after an event that neither starts it nor ends a wait before the branch", () => {
    expect(problemsOf(flow(asks, END))).toEqual([]);
    expect(problemsOf(flow({ ...wait("pause", "ask"), until: booked } as FlowStep, asksAfterBooking, END))).toEqual([]);
    expect(problemsOf(flow(wait("pause", "ask"), asksAfterBooking, END))).toEqual([
      "ask asks after visit_booked, which cannot have come",
    ]);
  });

  it("is refused where a message may go until the next wait, and none follows", () => {
    const first = late(message("hello", "pause"), "until_next_wait");
    expect(problemsOf(flow(first, wait("pause", "end"), END))).toEqual([]);
    expect(problemsOf(flow(wait("pause", "hello"), late(message("hello", "end"), "until_next_wait"), END))).toEqual([
      "hello may go until a wait that is not there",
    ]);
  });

  it("is refused where a message may go until its moment, and no wait for a time comes before it", () => {
    const last = late(message("hello", "end"), "until_moment");
    expect(problemsOf(flow(wait("pause", "hello"), last, END))).toEqual([]);
    expect(problemsOf(flow({ ...wait("pause", "hello"), until: booked } as FlowStep, last, END))).toEqual([
      "hello may go until a wait that is not there",
    ]);
  });
});

describe("a flow's waits", () => {
  const first = { setting: "check_in_days", key: "first" };
  const waits = (one: Extract<FlowStep, { kind: "wait" }>["until"], two: typeof one) =>
    flow(
      { id: "one", kind: "wait", until: one, next: "hello" },
      message("hello", "two"),
      {
        id: "two",
        kind: "wait",
        until: two,
        next: "end",
      },
      END,
    );
  const linked = waits({ after: "visit", by: { days: first } }, { after: "visit", by: { days: 7 } });

  it("are out of order where a setting puts one before the wait it follows", () => {
    expect(swappedWaits(linked, () => 10)).toEqual([{ step: "one", before: "two" }]);
    expect(swappedWaits(linked, () => 10).map(swappedWords)).toEqual(["two comes before one, which it follows"]);
    expect(swappedWaits(linked, () => 7)).toEqual([]);
    expect(swappedWaits(linked, () => null)).toEqual([]);
  });

  it("count back from a time ahead, so the longer one comes first", () => {
    const back = (one: number, two: number) =>
      swappedWaits(
        waits({ before: "credits_end", by: { days: one } }, { before: "credits_end", by: { days: two } }),
        () => null,
      );
    expect(back(30, 7)).toEqual([]);
    expect(back(7, 30)).toEqual([{ step: "one", before: "two" }]);
  });

  it("are held against each other in hours and in minutes", () => {
    const apart = (hours: number, minutes: number) =>
      swappedWaits(waits({ after: "visit", by: { hours } }, { after: "visit", by: { minutes } }), () => null);
    expect(apart(3, 120)).toEqual([{ step: "one", before: "two" }]);
    expect(apart(3, 240)).toEqual([]);
  });

  it("are not held against each other across moments", () => {
    expect(
      swappedWaits(waits({ after: "visit", by: { days: 7 } }, { after: "trigger", by: { days: 2 } }), () => null),
    ).toEqual([]);
  });

  it("are held against each other in hours and in days", () => {
    const apart = (hours: number, days: number) =>
      swappedWaits(waits({ after: "visit", by: { hours } }, { after: "visit", by: { days } }), () => null);
    expect(apart(200, 7)).toEqual([{ step: "one", before: "two" }]);
    expect(apart(168, 7)).toEqual([]);
    expect(apart(30, 2)).toEqual([]);
  });
});

describe("a flow with a call", () => {
  it("holds a place, or who left it by a fact would still be called", () => {
    expect(problemsOf({ ...WITH_A_CALL, falls: undefined })).toContain("it calls, and does not say it holds a place");
  });

  it("is whole, its branch reading the call's result and answers", () => {
    expect(problemsOf(WITH_A_CALL)).toEqual([]);
  });

  it("is refused where a branch reads an answer the question cannot have", () => {
    const steps = WITH_A_CALL.steps.map((step): FlowStep =>
      step.kind === "branch"
        ? { ...step, paths: [{ when: [{ step: "call", answer: "wears", is: "A hat" }], next: "sorry" }] }
        : step,
    );
    expect(problemsOf({ ...WITH_A_CALL, steps })).toEqual(["answer reads an answer wears cannot have"]);
  });

  it("may be published", () => {
    expect(publishProblems(WITH_A_CALL, {})).toEqual([]);
  });

  it("is not published while its locks cannot be read", () => {
    expect(publishProblems(flow(message("hello", "end"), END), null)).toEqual(["its locks cannot be read"]);
  });

  it.each([
    [9, 21, true],
    [8, 21, false],
    [9, 22, false],
    [0, 24, false],
    [21, 21, false],
  ])("calls from %d to %d: %s", (from, to, may) => {
    const steps = WITH_A_CALL.steps.map((step) => (step.kind === "call" ? { ...step, hours: { from, to } } : step));
    expect(FlowDefinition.safeParse({ ...WITH_A_CALL, steps }).success).toBe(may);
  });

  it("must say how long it waits for the result, and what follows without one", () => {
    const steps = WITH_A_CALL.steps.map((step) => (step.kind === "call" ? { ...step, longest: undefined } : step));
    expect(FlowDefinition.safeParse({ ...WITH_A_CALL, steps }).success).toBe(false);
  });
});
