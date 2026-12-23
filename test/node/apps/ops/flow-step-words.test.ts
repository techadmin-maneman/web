// What the Flows page says of the steps the migrations bring (apps/ops/src/flows/step-words.ts).

import { describe, expect, it } from "vitest";
import {
  askWords,
  lateWords,
  lineWords,
  oftenWords,
  placeWords,
  startWords,
  timeWords,
  waitWords,
  whenWords,
  whoWords,
} from "../../../../apps/ops/src/flows/step-words.ts";
import { FLOW_READS as FLOWS, flowRead } from "./flow-reads.ts";

function stepOf(name: string) {
  const [id = "", step] = name.split(".");
  const flow = flowRead(id);
  const found = flow.definition.steps.find((each) => each.id === step);
  if (found === undefined) throw new Error(`no step ${name}`);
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

  it.each([
    ["after", "Starts when a demo is done", "Everyone"],
    ["booking", "Starts when a demo is booked", "Demos"],
    ["service", "Starts when a second service is done", "The second service"],
    ["payments", "5 ways in", "Everyone"],
  ])("says what starts %s, and who it takes", (id, starts, who) => {
    expect([startWords(flowRead(id)), whoWords(flowRead(id))]).toEqual([starts, who]);
  });

  it("says when a message goes, and nothing of one that always goes at once", () => {
    const { flow, found } = stepOf("after.follow_up");
    expect(found.kind === "message" && timeWords(flow, found)).toMatch(/^From .+, until 2 days after the demo$/);
    const plain = flow.definition.steps.find((step) => step.kind === "message");
    if (plain?.kind !== "message") throw new Error("no message");
    expect(timeWords(flow, { ...plain, goes: "any_time", late: "any" })).toBeNull();
  });

  it("gives a message's first line past its greeting", () => {
    expect(lineWords("Hi Rohan, your demo is done.\nPick a day.")).toBe("Your demo is done. Pick a day.");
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

  it("says once a visit of a start about a visit, and names what any other is about", () => {
    const said = new Map(
      FLOWS.flatMap(({ definition: { starts } }) =>
        starts.filter(({ often }) => often === "once_a_subject").map((start) => [start.event, oftenWords(start)]),
      ),
    );
    expect(said.get("demo_done")).toBe("Once a visit");
    const byVisit = [...said].filter(([, words]) => words === "Once a visit").map(([event]) => event);
    expect(
      byVisit.filter((event) => !/visit|technician|service|fit|demo|client_not_home|nothing_to_pay/.test(event)),
    ).toEqual([]);
  });
});
