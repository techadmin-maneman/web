// Every fact a timed flow asks on its way is one its source reads (src/domain/flows/pass.ts): one left out would count as
// not so, and the message would go another way, or go where it is held back.

import { describe, expect, it } from "vitest";
import { AFTER_DEMO, AFTER_FIT, FIT_NUDGES, INVITE, REVIEW } from "../../../src/domain/flows/after-visit.ts";
import { CREDITS_ENDING } from "../../../src/domain/flows/credits-ending.ts";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { OWN_PATCH_CARE, OWN_PATCH_NUDGE } from "../../../src/domain/flows/own-patch.ts";
import type { Pass, Source } from "../../../src/domain/flows/pass.ts";
import { EVENING_BEFORE, TWO_HOURS_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { isBranch, isEnd, isWait } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";

type Step = FlowDefinition["steps"][number];

/** Each source, with the event its runs start from. */
const SOURCES: readonly (readonly [Source, string])[] = [
  [AFTER_DEMO, "demo_done"],
  [FIT_NUDGES, "demo_done"],
  [AFTER_FIT, "fit_done"],
  [REVIEW, "fit_done"],
  [INVITE, "service_done"],
  [OWN_PATCH_CARE, "own_patch_service_done"],
  [OWN_PATCH_NUDGE, "own_patch_marked"],
  [NEXT_SERVICE, "service_due"],
  [CREDITS_ENDING, "credits_ending"],
  [EVENING_BEFORE, "visit_booked"],
  [TWO_HOURS_BEFORE, "visit_booked"],
];

const db = databaseThrough();
const definitionOf = (flow: string): FlowDefinition =>
  FlowDefinition.parse(
    JSON.parse(String(db.prepare("SELECT definition FROM flow_versions WHERE flow_id = ?").get(flow)?.definition)),
  );

/** The steps a branch may lead to for a run started by `event`: one that asks only which event it was has one way. */
function waysOf(step: Extract<Step, { kind: "branch" }>, event: string): string[] {
  const conditions = step.paths.flatMap(({ when }) => when);
  if (!conditions.every((each) => "event" in each)) return [step.otherwise, ...step.paths.map(({ next }) => next)];
  const taken = step.paths.find(({ when }) => when.some((each) => "event" in each && each.event === event));
  return [taken?.next ?? step.otherwise];
}

/** The facts asked, and the waits met, from where a run of the source is walked. */
function asked(source: Source, event: string, from: string | undefined): { facts: Set<string>; waits: Set<string> } {
  const { steps, leaves } = definitionOf(source.flow);
  const facts = new Set<string>(leaves);
  const waits = new Set<string>();
  const toRead = [from ?? steps[0]?.id];
  const seen = new Set<string>();
  for (const id of toRead) {
    const step = steps.find((each) => each.id === id);
    if (step === undefined || seen.has(step.id)) continue;
    seen.add(step.id);
    const conditions = isBranch(step) ? step.paths.flatMap(({ when }) => when) : "unless" in step ? step.unless : [];
    for (const each of conditions ?? []) {
      if ("fact" in each) facts.add(each.fact);
      if ("not" in each) facts.add(each.not);
    }
    if (isWait(step)) waits.add(step.id);
    if (isBranch(step)) toRead.push(...waysOf(step, event));
    else if (!isEnd(step)) toRead.push(step.next);
  }
  // Whether they agreed is asked by the message itself, last (src/policy/flow-walk.ts).
  facts.delete("agreed_to_launches");
  facts.delete("agreed_to_visits");
  return { facts, waits };
}

describe("the source of a timed flow", () => {
  it.each(SOURCES.map(([source, event]) => [`${source.flow}: ${source.waits.join(", ")}`, source, event] as const))(
    "reads every fact on its way, %s",
    (_, source, event) => {
      const pass: Pick<Pass, "now" | "valueOf"> = { now: new Date("2026-09-21T12:30:00Z"), valueOf: () => 1 };
      const reads = source.reads(pass as Pass, () => "?");
      const { facts, waits } = asked(source, event, reads.known?.step);
      expect(source.waits.filter((wait) => !waits.has(wait))).toEqual([]);
      expect([...facts].filter((fact) => !Object.hasOwn(reads.facts, fact))).toEqual([]);
    },
  );
});
