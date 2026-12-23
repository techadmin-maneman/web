// What the drawer that publishes a flow says of its draft (apps/ops/src/flows/publish-words.ts).

import { describe, expect, it } from "vitest";
import {
  BACK,
  branchAdded,
  fallAdded,
  messageGoes,
  ON,
  pathMoved,
  removed,
  switched,
  waitAdded,
} from "../../../../apps/ops/src/flows/flow-edit.ts";
import { changeWords, checksOf, readAs } from "../../../../apps/ops/src/flows/publish-words.ts";
import { flowChanges } from "../../../../src/policy/flow-diff.ts";
import type { FlowDefinition } from "../../../../src/policy/flows.ts";
import { flowRead } from "./flow-reads.ts";

const AFTER = flowRead("after");
const steps = AFTER.definition.steps;
const message = steps.find((step) => step.kind === "message" && step.goes !== "any_time");
const branch = steps.find((step) => step.kind === "branch" && step.paths.length > 1);
if (message === undefined || branch === undefined) throw new Error("After the demo has lost its steps");

function said(now: FlowDefinition | null): string[] {
  if (now === null) throw new Error("no such edit");
  const draft = readAs(AFTER, now);
  return flowChanges(AFTER.definition, now).map((change) => changeWords(AFTER, draft, change));
}

describe("a draft's changes in words", () => {
  it("says what a message did and what it does now", () => {
    expect(said(switched(AFTER.definition, message.id, false))).toEqual([expect.stringMatching(/: on, now off$/)]);
    expect(said(messageGoes(AFTER.definition, message.id, "any_time"))).toEqual([
      expect.stringMatching(/: from 6 pm, now at once$/),
    ]);
  });

  it("says where a wait now sends those it is past for, and a path's new name", () => {
    const steps = AFTER.definition.steps.map((step) =>
      step.id === "two_days" && step.kind === "wait" && "by" in step.until
        ? { ...step, until: { ...step.until, if_past: "week" } }
        : step,
    );
    expect(said({ ...AFTER.definition, steps })).toEqual([
      expect.stringMatching(/^“.+”, if it’s already past: goes straight on, now \S/),
    ]);
    const asides = AFTER.definition.asides?.map((aside) => ({ ...aside, name: "Gone quiet" })) ?? [];
    expect(said({ ...AFTER.definition, asides })).toEqual(["Path: Lost, now Gone quiet"]);
  });

  it("names each step added or removed by its kind", () => {
    const counted = { side: "after", moment: "trigger" } as const;
    const wait = waitAdded(AFTER, "start", { id: "wait_1", counted, past: "on", unit: "days", many: 4 });
    expect(said(wait)).toEqual([expect.stringMatching(/^Added: Wait, 4 days after /)]);
    const paths = [{ when: [{ fact: "fit_was_booked" } as const], to: ON }];
    const parted = branchAdded(AFTER, "start", { id: "branch_1", paths, otherwise: ON });
    expect(said(parted)).toContainEqual(expect.stringMatching(/^Added: “.+”, with 2 paths$/));
    expect(said(removed(AFTER.definition, message.id))).toContainEqual(
      expect.stringMatching(/^Removed: WhatsApp message, /),
    );
  });

  it("says a branch's paths and a fall-off by their words", () => {
    expect(said(pathMoved(AFTER.definition, branch.id, 0, 1))).toEqual([
      expect.stringMatching(/^“.+”: its paths in a new order$/),
    ]);
    const fall = { at: "flow", happens: "credits_given_back", to: message.id } as const;
    expect(fall.to).not.toBe(BACK);
    const falls = said(fallAdded(AFTER.definition, fall, { fall: "fall_9", end: "end_9" }));
    expect(falls).toEqual([expect.stringMatching(/^Added: Fall-off, \S/)]);
  });
});

describe("the checks before publishing", () => {
  it("are all met where nothing is wrong", () => {
    const checks = checksOf(AFTER, []);
    expect(checks).toHaveLength(4);
    expect(checks.every(({ isMet }) => isMet)).toBe(true);
  });

  it("say first what is wrong, in place of the check it fails", () => {
    const checks = checksOf(AFTER, [
      { check: "approved", step: message.id },
      { check: "nowhere", of: "step", id: message.id },
    ]);
    expect(checks.map(({ isMet }) => isMet)).toEqual([false, false, true, true]);
    expect(checks[0]?.words).toMatch(/^WhatsApp hasn’t approved “.+” yet\.$/);
    expect(checks[1]?.words).toMatch(/^“.+” leads nowhere\. Choose where they go\.$/);
  });
});
