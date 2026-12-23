// What the Flows page says of the steps the migrations bring (apps/ops/src/flows/step-words.ts).

import { describe, expect, it } from "vitest";
import {
  askWords,
  lateWords,
  placeWords,
  waitWords,
  whenWords,
  type FlowRead,
} from "../../../../apps/ops/src/flows/step-words.ts";
import { linksOf } from "../../../../src/policy/flow-lengths.ts";
import { FlowDefinition } from "../../../../src/policy/flows.ts";
import { databaseThrough } from "../../database/migrations.ts";

const FLOWS = databaseThrough()
  .prepare(`SELECT flow_id, MAX(version), definition FROM flow_versions WHERE in_force_at IS NOT NULL GROUP BY flow_id`)
  .all()
  .map((row): FlowRead => {
    const definition = FlowDefinition.parse(JSON.parse(String(row.definition)));
    const links = linksOf(definition).map((link) => ({ ...link, value: 3 }));
    return { id: String(row.flow_id), definition, links, reminder_hour: 18 };
  });

function stepOf(name: string) {
  const [id, step] = name.split(".");
  const flow = FLOWS.find((each) => each.id === id);
  const found = flow?.definition.steps.find((each) => each.id === step);
  if (flow === undefined || found === undefined) throw new Error(`no step ${name}`);
  return { flow, found };
}

describe("the Flows page's words for a step", () => {
  it.each([
    ["after.few_hours", "3 hours after the demo"],
    ["day.evening_before", "The day before the visit"],
    ["day.two_hours_before", "2 hours before the demo"],
    ["credits.out", "The day they run out"],
    ["own.own_lost", "4 days after the welcome"],
    ["moves.answer", "Until they move it, 3 hours at most"],
  ])("says how long %s waits", (name, words) => {
    const { flow, found } = stepOf(name);
    expect(found.kind === "wait" && waitWords(flow, found)).toBe(words);
  });

  it.each([
    ["after.follow_up", "until 2 days after the demo"],
    ["own.care", "until 2 days after the service"],
    ["day.soon", "until the demo starts"],
    ["credits.last", "until they run out"],
    ["day.at_gate", "or within 10 minutes"],
    ["after.nudge", "that day only"],
  ])("says how late %s may still go", (name, words) => {
    const { flow, found } = stepOf(name);
    expect(found.kind === "message" && lateWords(flow, found)).toBe(words);
  });

  it("has words of its own for every wait, path and question", () => {
    for (const flow of FLOWS) {
      for (const step of flow.definition.steps) {
        expect(placeWords(flow, step.id), step.id).not.toMatch(/_|Nowhere|WhatsApp message|Which\?$/);
        if (step.kind === "wait") expect(waitWords(flow, step)).not.toMatch(/_|undefined|Some time/);
        if (step.kind !== "branch") continue;
        expect(askWords(flow, step.id), step.id).not.toBe("Which?");
        for (const { when } of step.paths) expect(whenWords(flow, when)).not.toMatch(/_|undefined|^: /);
      }
    }
  });
});
