// What a flow can be asked about the people in it (src/policy/flow-answers.ts), held to what its sources read.

import { describe, expect, it } from "vitest";
import type { Pass } from "../../../src/domain/flows/pass.ts";
import { answersOf, changesOf, unansweredIn } from "../../../src/policy/flow-answers.ts";
import { FLOW_CHANGES, hasCome } from "../../../src/policy/flow-changes.ts";
import { MADE_FLOW_FACTS } from "../../../src/policy/flow-starts.ts";
import type { FlowFact } from "../../../src/policy/flow-walk.ts";
import { FLOW_FACTS, fallsOf, type FlowDefinition } from "../../../src/policy/flows.ts";
import { FLOW_READS, flowRead } from "../apps/ops/flow-reads.ts";
import { databaseThrough } from "../database/migrations.ts";
import { SOURCES } from "./sources.ts";

const CONSENTS: readonly string[] = ["agreed_to_launches", "agreed_to_visits"];
const pass = { now: new Date("2026-09-21T12:30:00Z"), valueOf: () => 1 } as unknown as Pass;
/** The facts every source of a flow reads. */
const readIn = (flow: string): string[] => {
  const [first = [], ...others] = SOURCES.filter(([source]) => source.flow === flow).map(([source]) =>
    Object.keys(source.reads(pass, () => "?").facts),
  );
  return first.filter((fact) => others.every((each) => each.includes(fact)));
};
const TIMED = [...new Set(SOURCES.map(([{ flow }]) => flow))];

describe("what a flow can be asked", () => {
  it.each(TIMED)("is what each of its sources reads, and the consents: %s", (flow) => {
    const answers: readonly string[] = answersOf(flow);
    expect(answers.filter((fact) => !CONSENTS.includes(fact)).sort()).toEqual(
      readIn(flow)
        .filter((fact) => !CONSENTS.includes(fact))
        .sort(),
    );
    expect(CONSENTS.filter((consent) => !answers.includes(consent))).toEqual([]);
  });

  it("is that of a flow ops made where the messages go at once, and nothing where nobody may add to them", () => {
    const db = databaseThrough();
    const atOnce = FLOW_READS.filter(({ id }) => !TIMED.includes(id));
    const isLocked = ({ id }: { readonly id: string }) =>
      db.prepare("SELECT locked FROM flows WHERE id = ?").get(id)?.locked === 1;
    expect(atOnce.filter(isLocked).length).toBeGreaterThan(0);
    for (const flow of atOnce) expect(answersOf(flow.id), flow.id).toEqual(isLocked(flow) ? [] : MADE_FLOW_FACTS);
  });

  it("lets a fall-off watch only what those facts settle", () => {
    const run = (facts: readonly FlowFact[]) => ({ facts: new Set(facts), done: new Map() });
    const ofNext = ["agreed_to_launches", "next_visit_booked", "next_visit_called_off", "replied"];
    expect(changesOf("next")).toEqual(ofNext);
    for (const flow of TIMED) {
      const answers = answersOf(flow);
      const unread: FlowFact[] = FLOW_FACTS.filter((fact) => !answers.includes(fact));
      for (const change of changesOf(flow))
        for (const known of [[], answers])
          expect(hasCome(change, run([...known, ...unread])), change).toBe(hasCome(change, run(known)));
    }
    expect(FLOW_CHANGES.length).toBeGreaterThan(changesOf("after").length);
  });
});

describe("an edit of a flow", () => {
  const { definition } = flowRead("after");
  const asking = (fact: FlowFact): FlowDefinition => ({
    ...definition,
    steps: definition.steps.map((step) =>
      step.id === "going_ahead" && step.kind === "branch"
        ? { ...step, paths: [...step.paths, { when: [{ not: fact }], next: step.otherwise }] }
        : step,
    ),
  });

  it("asks only what the flow can tell", () => {
    expect(unansweredIn("after", definition, asking("on_order"))).toEqual([]);
    expect(unansweredIn("after", definition, asking("booked_since"))).toEqual([
      "booked_since is not known in this flow",
    ]);
  });

  it("watches only for what the flow can tell", () => {
    const watching: FlowDefinition = {
      ...definition,
      falls: [...(definition.falls ?? []), { id: "added", happens: "credits_used", next: "end" }],
    };
    expect(unansweredIn("after", definition, watching)).toEqual(["credits_used is not known in this flow"]);
  });

  it("may keep what stood before it", () => {
    for (const flow of FLOW_READS) expect(unansweredIn(flow.id, flow.definition, flow.definition), flow.id).toEqual([]);
    for (const flow of FLOW_READS.filter(({ id }) => TIMED.includes(id)))
      expect(fallsOf(flow.definition).filter(({ happens }) => !changesOf(flow.id).includes(happens))).toEqual([]);
  });
});
