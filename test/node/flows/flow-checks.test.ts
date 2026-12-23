// What a draft is held to before it is published (src/policy/flow-checks.ts): each check refused by the draft that breaks
// it, and none by a flow in force today.

import { describe, expect, it } from "vitest";
import { consentOfMessage } from "../../../src/policy/consents.ts";
import { publishFaults } from "../../../src/policy/flow-checks.ts";
import { FlowDefinition, type FlowStep } from "../../../src/policy/flows.ts";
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
/** No new words, and none that name a time. */
const UNHELD = { standings: new Map(), callsToApprove: new Set<string>(), times: new Map(), was: null } as const;
const faults = (definition: FlowDefinition, approved: readonly string[] = ["hello_v1", "nudge_v1"]) =>
  publishFaults(definition, {
    locks: {},
    valueOf: () => null,
    approved: new Set(approved),
    launches: new Set(["nudge_v1"]),
    ...UNHELD,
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
