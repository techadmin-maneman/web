// Every fact a timed flow asks on its way is one its source reads (src/domain/flows/pass.ts): one left out would count as
// not so, and the message would go another way, or go where it is held back.

import { describe, expect, it } from "vitest";
import type { Pass, Source } from "../../../src/domain/flows/pass.ts";
import { isBranch, isEnd, isWait } from "../../../src/policy/flow-walk.ts";
import { FlowDefinition } from "../../../src/policy/flows.ts";
import { databaseThrough } from "../database/migrations.ts";
import { SOURCES } from "./sources.ts";

type Step = FlowDefinition["steps"][number];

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
