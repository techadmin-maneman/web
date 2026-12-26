// What a draft is held to before it is published (src/policy/flow-checks.ts): each check refused by the draft that breaks
// it, and none by a flow in force today.

import { describe, expect, it } from "vitest";
import { consentOfMessage } from "../../../src/policy/consents.ts";
import { publishFaults } from "../../../src/policy/flow-checks.ts";
import { FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
import type { TimeSaid } from "../../../src/policy/time-words.ts";
import { databaseThrough } from "../database/migrations.ts";

const message = (id: string, next: string, more: Partial<Extract<FlowStep, { kind: "message" }>> = {}): FlowStep => ({
  id,
  kind: "message",
  template: `${id}_v1`,
  goes: "any_time",
  late: "any",
  next,
  ...more,
});
const wait = (id: string, days: number, next: string): FlowStep => ({
  id,
  kind: "wait",
  until: { after: "visit", by: { days } },
  next,
});
const agreed: FlowStep = {
  id: "agreed",
  kind: "branch",
  paths: [
    {
      when: [{ not: "agreed_to_launches" }],
      next: "end",
      falls: [{ id: "agreed.yes", happens: "agreed_to_launches", next: "nudge" }],
    },
  ],
  otherwise: "nudge",
};
const end: FlowStep = { id: "end", kind: "end", outcome: "done" };

const flow = (steps: FlowStep[], more: Partial<FlowDefinition> = {}): FlowDefinition => ({
  starts: [{ event: "demo_done", often: "once_a_subject" }],
  only_for: [],
  leaves: [],
  falls: [],
  steps,
  ...more,
});
const BOOKED: FlowDefinition["starts"] = [{ event: "visit_booked", often: "every_time" }];
/** A release's flow, with no new words, none that name a time, and calls placed. */
const UNHELD = {
  ...{ made: false, was: null, callsOn: true, standings: new Map<string, never>() },
  kinds: new Map([["demo_booking", []]]),
  ...{ callsToApprove: new Set<string>(), times: new Map<string, readonly TimeSaid[]>() },
} as const;
const faults = (
  definition: FlowDefinition,
  approved: readonly string[] = ["hello_v1", "nudge_v1"],
  { made = false } = {},
) =>
  publishFaults(definition, {
    locks: {},
    valueOf: () => null,
    approved: new Set(approved),
    launches: new Set(["nudge_v1"]),
    ...UNHELD,
    made,
  });

const good = [
  wait("two_days", 2, "hello"),
  message("hello", "week"),
  wait("week", 7, "agreed"),
  agreed,
  message("nudge", "end"),
  end,
];
/** The same with one step in another's place, or with none. */
const with_ = (id: string, step: FlowStep | null): FlowStep[] =>
  good.flatMap((each) => (each.id === id ? (step ?? []) : [each]));

describe("a draft", () => {
  it("may be published where every check holds", () => {
    expect(faults(flow(good))).toEqual([]);
  });

  it("may not with two waits out of order", () => {
    expect(faults(flow(with_("two_days", wait("two_days", 9, "hello"))))).toEqual([
      { check: "waits", step: "two_days", before: "week" },
    ]);
  });

  it("may not with a step, a fall-off or a path of its own that leads nowhere", () => {
    expect(faults(flow(with_("hello", message("hello", "gone")))).slice(0, 1)).toEqual([
      { check: "nowhere", of: "step", id: "hello" },
    ]);
    const lost = { falls: [{ id: "lost", happens: "demo_lost" as const, next: "gone" }] };
    expect(faults(flow(good, lost))).toEqual([{ check: "nowhere", of: "fall", id: "lost" }]);
    const aside = { asides: [{ id: "lost_path", name: "Lost", next: "gone", falls: [] }] };
    expect(faults(flow(good, aside))).toEqual([{ check: "nowhere", of: "aside", id: "lost_path" }]);
  });

  it("may not with a step nothing leads to", () => {
    expect(faults(flow([...good, message("alone", "end", { template: "hello_v1" })]))).toEqual([
      { check: "unreached", step: "alone" },
    ]);
  });

  it("may not with a launch message some way to which asks for no yes, by a step or by a fall-off", () => {
    const launches = [{ check: "launches", step: "nudge" }];
    expect(faults(flow(with_("agreed", { ...agreed, paths: [{ when: [{ fact: "demo" }], next: "end" }] })))).toEqual(
      launches,
    );
    const lost = { falls: [{ id: "lost", happens: "demo_lost" as const, next: "nudge" }] };
    expect(faults(flow(good, lost))).toEqual(launches);
    const either: FlowStep = {
      ...agreed,
      paths: [{ when: [{ fact: "agreed_to_launches" }, { fact: "demo" }], next: "nudge" }],
      otherwise: "end",
    };
    expect(faults(flow(with_("agreed", either)))).toEqual(launches);
    const only: FlowStep = { ...either, paths: [{ when: [{ fact: "agreed_to_launches" }], next: "nudge" }] };
    expect(faults(flow(with_("agreed", only)))).toEqual([]);
  });

  it("may not with a message WhatsApp has not approved, unless it is off", () => {
    expect(faults(flow(good), ["nudge_v1"])).toEqual([{ check: "approved", step: "hello" }]);
    expect(faults(flow(with_("hello", message("hello", "week", { off: true }))), ["nudge_v1"])).toEqual([]);
  });

  it("may not, of ops' own, with a wait that counts from a day not everyone in it has", () => {
    const starting = (...events: ("visit_booked" | "number_left" | "credits_ending")[]) => {
      const before: FlowStep = {
        id: "before",
        kind: "wait",
        until: { before: "visit", by: { days: 1 } },
        next: "hello",
      };
      const starts = events.map((event) => ({ event, often: "every_time" as const }));
      return faults(flow([before, message("hello", "end"), end], { starts }), undefined, { made: true });
    };
    const day = { check: "day", step: "before" };
    expect(starting("visit_booked")).not.toContainEqual(day);
    expect(starting("visit_booked", "number_left")).toContainEqual(day);
    expect(starting("credits_ending")).toContainEqual(day);
  });

  it("may not, of ops' own, with nothing to send", () => {
    expect(faults(flow([end]), undefined, { made: true })).toEqual([{ check: "empty" }]);
  });

  it("may not with words untrue at their time, never published before too", () => {
    const eve: FlowStep = { id: "eve", kind: "wait", until: { before: "visit", by: { days: 1 } }, next: "hello" };
    const told = publishFaults(flow([eve, message("hello", "end"), end], { starts: BOOKED }), {
      ...{ locks: {}, valueOf: () => null, approved: new Set(["hello_v1"]), launches: new Set<string>(), ...UNHELD },
      times: new Map([["hello_v1", [{ time: "today", word: "today" }]]]),
    });
    expect(told).toEqual([{ check: "untrue", step: "hello", word: "today", wait: "eve" }]);
  });

  it("may not with new words WhatsApp has not passed, unless the message is off", () => {
    const held = (definition: FlowDefinition) =>
      publishFaults(definition, {
        locks: {},
        valueOf: () => null,
        approved: new Set(["hello_v1", "nudge_v1"]),
        launches: new Set(),
        ...UNHELD,
        standings: new Map([["hello_v1", "refused"]]),
      });
    expect(held(flow(good))).toEqual([{ check: "new_words", step: "hello", standing: "refused" }]);
    expect(held(flow(with_("hello", message("hello", "week", { off: true }))))).toEqual([]);
  });

  it("may not with a call's new words no one has approved, unless the call is off", () => {
    const ring = (more: object = {}) => ({
      id: "hello",
      kind: "call" as const,
      call_kind: "demo_booking",
      script: { en: "Hello {{1}}.", hi: "नमस्ते {{1}}।" },
      asks: [],
      tries: 1,
      hours_apart: 1,
      hours: { from: 10, to: 19 },
      longest: { days: 1 },
      if_none: "week",
      next: "week",
      ...more,
    });
    const held = (step: FlowStep, waiting: string) =>
      publishFaults(flow(with_("hello", step)), {
        locks: {},
        valueOf: () => null,
        approved: new Set(["nudge_v1"]),
        launches: new Set(),
        ...UNHELD,
        callsToApprove: new Set([waiting]),
      }).filter(({ check }) => check === "new_words");
    expect(held(ring(), "hello")).toEqual([{ check: "new_words", step: "hello", standing: "draft" }]);
    expect(held(ring(), "week")).toEqual([]);
    expect(held(ring({ off: true }), "hello")).toEqual([]);
  });

  it("may not with anything else that stops it being walked, nor while its locks cannot be read", () => {
    const twice = flow(good, { starts: [...flow(good).starts, ...flow(good).starts] });
    expect(faults(twice)).toEqual([{ check: "whole", problem: "one event starts it twice" }]);
    const unlocked = {
      locks: null,
      valueOf: () => null,
      approved: new Set(["hello_v1", "nudge_v1"]),
      launches: new Set<string>(),
      ...UNHELD,
    };
    expect(publishFaults(flow(good), unlocked)).toEqual([{ check: "whole", problem: "its locks cannot be read" }]);
  });

  it.each([
    ["within them", { opens: 540, closes: 1260 }, []],
    ["for a minute", { opens: 540, closes: 1021 }, []],
    ["never", { opens: 540, closes: 1020 }, ["ring"]],
    ["never, as they begin too late", { opens: 1140, closes: 1260 }, ["ring"]],
  ])("a call whose hours meet the calling hours %s", (_, set, never) => {
    const ring: FlowStep = {
      ...{
        id: "ring",
        kind: "call",
        call_kind: "demo_booking",
        script: { en: "Hello", hi: "" },
        asks: [],
        tries: 1,
        hours_apart: 1,
      },
      ...{ hours: { from: 17, to: 19 }, longest: { days: 1 }, if_none: "end", next: "end" },
    };
    const against = {
      ...{ locks: {}, approved: new Set<string>(), launches: new Set<string>(), ...UNHELD },
      valueOf: ({ setting, key }: { setting: string; key?: string | undefined }) =>
        setting === "call_hours" ? (key === "opens" ? set.opens : set.closes) : null,
    };
    expect(publishFaults(flow([ring, end]), against)).toEqual(
      never.map((id) => ({ check: "whole", problem: `${id} is never within the call hours` })),
    );
    expect(publishFaults(flow([{ ...ring, off: true }, end]), against)).toEqual([]);
  });

  it("a call where none is placed yet, but for one switched off", () => {
    const ring = (id: string, next: string): Extract<FlowStep, { kind: "call" }> => ({
      ...{
        id,
        kind: "call",
        call_kind: "demo_booking",
        script: { en: "Hello", hi: "" },
        asks: [],
        tries: 1,
        hours_apart: 1,
      },
      ...{ hours: { from: 9, to: 21 }, longest: { days: 1 }, if_none: next, next },
    });
    const against = { locks: {}, valueOf: () => null, approved: new Set<string>(), launches: new Set<string>() };
    const faults = (steps: FlowStep[]) => publishFaults(flow(steps), { ...against, ...UNHELD, callsOn: false });
    expect(faults([ring("one", "two"), ring("two", "end"), end])).toEqual([{ check: "calls_off" }]);
    expect(faults([{ ...ring("one", "end"), off: true }, end])).toEqual([]);
  });

  // Never on the visit's own day, so the day before is the last it may go.
  it.each([
    ["the evening before, once its hours are over", { days: 1 }, "20:00", 1260, ["ring"]],
    ["the evening before, as they end", { days: 1 }, "18:00", 1260, ["ring"]],
    ["the evening before, within them", { days: 1 }, "17:59", 1260, []],
    ["the evening before, once ops' hours are over", { days: 1 }, "17:00", 1020, ["ring"]],
    ["two days before, however late", { days: 2 }, "20:00", 1260, []],
    ["the day itself", { days: 0 }, "20:00", 1260, []],
  ])("a call after a wait that ends %s", (_, by, at, closes, never) => {
    const ring: FlowStep = {
      ...{
        id: "ring",
        kind: "call",
        call_kind: "demo_booking",
        script: { en: "Hello", hi: "" },
        asks: [],
        tries: 1,
        hours_apart: 1,
      },
      ...{ hours: { from: 9, to: 18 }, longest: { days: 1 }, if_none: "end", next: "end" },
    };
    const before: FlowStep = { id: "before", kind: "wait", until: { before: "visit", by, at }, next: "ring" };
    const against = {
      ...{ locks: {}, approved: new Set<string>(), launches: new Set<string>(), ...UNHELD },
      valueOf: ({ setting, key }: { setting: string; key?: string | undefined }) =>
        setting === "call_hours" ? (key === "opens" ? 540 : closes) : null,
    };
    const definition = flow([before, ring, end], { starts: [{ event: "visit_booked", often: "every_time" }] });
    expect(publishFaults(definition, against)).toEqual(
      never.map((id) => ({ check: "whole", problem: `${id} is never within the call hours` })),
    );
  });
});

describe("the flows in force", () => {
  const rows = databaseThrough()
    .prepare(`SELECT flow_id, MAX(version), definition FROM flow_versions WHERE live_at IS NOT NULL GROUP BY flow_id`)
    .all();

  it.each(rows.map((row) => [String(row.flow_id), String(row.definition)]))("%s asks for each yes", (_, text) => {
    const definition = FlowDefinition.parse(JSON.parse(text));
    const templates = definition.steps.flatMap((step) => (step.kind === "message" ? [step.template] : []));
    const launches = new Set(templates.filter((each) => consentOfMessage(each) === "whatsapp_launches"));
    // Every setting at one figure would put waits out of order, so none is asked.
    const against = { locks: {}, valueOf: () => null, approved: new Set(templates), launches, ...UNHELD };
    expect(publishFaults(definition, against)).toEqual([]);
  });
});
