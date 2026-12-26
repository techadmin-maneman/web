// Which waits each job serves (src/domain/flows/served.ts): of the flows as a release brought them just those its source
// lists, and of one ops changed those too that they added or gave a time of their own.

import { describe, expect, it } from "vitest";
import { closingBefore, type FlowToRun, type Pass, type Source } from "../../../src/domain/flows/pass.ts";
import { servedBy } from "../../../src/domain/flows/served.ts";
import { figuresOf } from "../../../src/domain/flows/timed.ts";
import { CREDIT_REMINDER_DAYS } from "../../../src/policy/credit-reminders.ts";
import { FlowDefinition, problemsOf, type FlowStep } from "../../../src/policy/flows.ts";
import { CHECK_IN_DAYS } from "../../../src/policy/follow-ups.ts";
import { NEXT_VISIT_DAYS } from "../../../src/policy/next-visit.ts";
import { OWN_PATCH_NUDGE_DAYS } from "../../../src/policy/own-patch.ts";
import { PERSON_LIMITS } from "../../../src/policy/person-limits.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../../src/policy/job-visibility.ts";
import { PROMOTION_TIMES } from "../../../src/policy/promotion-times.ts";
import { databaseThrough } from "../database/migrations.ts";
import { SOURCES } from "./sources.ts";

const FIGURES = {
  checkInDays: CHECK_IN_DAYS,
  creditReminderDays: CREDIT_REMINDER_DAYS,
  nextVisitDays: NEXT_VISIT_DAYS,
  ownPatchNudgeDays: OWN_PATCH_NUDGE_DAYS,
  personLimits: PERSON_LIMITS,
  promotionTimes: PROMOTION_TIMES,
  reminderHour: DAY_BEFORE_REMINDER_HOUR,
};
const db = databaseThrough();
const versionsOf = (flow: string) =>
  db
    .prepare("SELECT version, definition FROM flow_versions WHERE flow_id = ? ORDER BY version")
    .all(flow)
    .map((row): [number, FlowDefinition] => [
      Number(row.version),
      FlowDefinition.parse(JSON.parse(String(row.definition))),
    ]);
const HOURS = { hours: DAY_BEFORE_REMINDER_HOUR, promotionTimes: PROMOTION_TIMES };
const pass = { now: new Date("2026-09-21T12:30:00Z"), valueOf: () => 1 } as unknown as Pass;
const served = (source: Source, versions: readonly (readonly [number, FlowDefinition])[]) => {
  const flow: FlowToRun = { id: source.flow, version: versions.at(-1)?.[0] ?? 0, versions: new Map(versions) };
  return servedBy(pass, flow, source).map(({ wait, by }) => (by === "moment" ? wait : `${wait} (${by})`));
};

describe("the flows a release brought", () => {
  const cases = SOURCES.flatMap(([source]) =>
    versionsOf(source.flow).map(([version, steps]) => [source.flow, version, source, steps] as const),
  );
  it.each(cases)("have just the waits their jobs list, %s %i", (_flow, version, source, steps) => {
    // The wait to at risk is listed for placing someone at it, and sends nothing.
    expect(served(source, [[version, steps]])).toEqual(source.waits.filter((wait) => wait !== "past_due"));
  });
});

describe("when a flow's runs are closed", () => {
  const settings = figuresOf(FIGURES);
  const at = { ...HOURS, now: new Date("2026-09-21T12:30:00Z"), valueOf: settings } as unknown as Pass;
  it.each(SOURCES.map(([source]) => [source.flow, source.waits.join(" "), source] as const))(
    "is as its job says while no wait is changed, %s %s",
    (flow, _waits, source) => {
      const versions = new Map(versionsOf(flow));
      const run: FlowToRun = { id: flow, version: Math.max(...versions.keys()), versions };
      expect(closingBefore(at, run, source)).toEqual(source.closesBefore(at));
    },
  );

  it("is 24 months on at the latest, however long ops made its waits", () => {
    const [source] = SOURCES[1] ?? [];
    const definition = versionsOf("after").at(-1)?.[1];
    if (source === undefined || definition === undefined) throw new Error("no flow after");
    // Three waits of a year, each from the message before it.
    const steps = definition.steps.map((step): FlowStep => {
      if (step.kind !== "wait") return step;
      const after = { two_days: { step: "follow_up" }, week: { step: "nudge" } }[step.id] ?? ("visit" as const);
      return { ...step, until: { after, by: { days: 365 } } };
    });
    const run: FlowToRun = { id: "after", version: 1, versions: new Map([[1, { ...definition, steps }]]) };
    expect(closingBefore(at, run, source)?.toISOString()).toBe("2024-09-21T12:30:00.000Z");
  });
});

describe("a flow ops changed", () => {
  type Wait = Extract<FlowStep, { kind: "wait" }>;
  /** The newest version of a flow, with a wait set just before a step, or one of its own given another time. */
  const changed = (flow: string, waits: Readonly<Record<string, Wait["until"]>>, before?: string) => {
    const definition = versionsOf(flow).at(-1)?.[1];
    if (definition === undefined) throw new Error(`no flow ${flow}`);
    const steps = definition.steps.map((step): FlowStep => {
      const until = waits[step.id];
      if (step.kind === "wait" && until !== undefined) return { ...step, until };
      return step.kind === "branch" || step.kind === "end" || step.next !== before ? step : { ...step, next: "added" };
    });
    const added = waits.added;
    const all: FlowStep[] =
      added === undefined ? steps : [...steps, { id: "added", kind: "wait", until: added, next: before ?? "" }];
    const now = { ...definition, steps: all };
    expect(problemsOf(now)).toEqual([]);
    return now;
  };
  const jobsOf = (definition: FlowDefinition, flow: string) =>
    Object.fromEntries(
      SOURCES.filter(([source]) => source.flow === flow).map(([source]) => [
        source.waits.join(" "),
        served(source, [[3, definition]]),
      ]),
    );

  it("has a wait of its own served beside the ones it stood with", () => {
    const own = changed("after", { week_own: { after: "visit", by: { days: 10 } } });
    expect(jobsOf(own, "after")).toEqual({
      few_hours: ["few_hours"],
      "two_days week": ["two_days", "week", "week_own"],
    });
  });

  it("has an added wait served with the one before it", () => {
    const added = changed("fit", { added: { after: "visit", by: { days: 9 } } }, "second_check_in");
    expect(jobsOf(added, "fit")).toEqual({
      "few_hours first_days weeks": ["few_hours", "first_days", "added"],
      week: ["week"],
    });
  });

  it("has one that counts from a message found by who stands at it, but from the welcome by its moment", () => {
    const after = changed("after", { week: { after: { step: "nudge" }, by: { days: 4 } } });
    expect(jobsOf(after, "after")["two_days week"]).toEqual(["two_days", "week (standing)", "week_own"]);
    const own = changed("own", { added: { after: { step: "care" }, by: { days: 4 } } }, "end");
    expect(jobsOf(own, "own")).toEqual({ few_hours: ["few_hours"], few_days: ["few_days"] });
  });

  it("has the waits of the versions runs are still on served with it", () => {
    const [source] = SOURCES.find(([each]) => each.waits.includes("two_days")) ?? [];
    if (source === undefined) throw new Error("no nudges");
    const now = changed("after", { week: { after: { step: "nudge" }, by: { days: 4 } } });
    expect(served(source, [...versionsOf("after"), [3, now]])).toEqual([
      "two_days",
      "week (standing)",
      "week_own",
      "week",
    ]);
  });
});
