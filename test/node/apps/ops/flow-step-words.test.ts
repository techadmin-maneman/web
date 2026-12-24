// What the Flows page says of the steps the migrations bring (apps/ops/src/flows/step-words.ts).

import { describe, expect, it } from "vitest";
import {
  askWords,
  callHoursWords,
  lateWords,
  lineWords,
  oftenWords,
  placeWords,
  startWords,
  startsWords,
  timeWords,
  waitWords,
  whenWords,
  whoWords,
} from "../../../../apps/ops/src/flows/step-words.ts";
import { drawers } from "../../../../apps/ops/src/content/flow-drawers.ts";
import { flowPage, flows, PLACES, steps } from "../../../../apps/ops/src/content/flows.ts";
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

  it("call a step that has gone nowhere, whatever its place was called", () => {
    for (const flow of FLOWS)
      for (const { id } of flow.definition.steps) {
        const steps = flow.definition.steps.filter((step) => step.id !== id);
        expect(placeWords({ ...flow, definition: { ...flow.definition, steps } }, id), `${flow.id} ${id}`).toBe(
          "Nowhere",
        );
      }
  });

  it("names each step by the path a release put it first on", () => {
    for (const [place, words] of Object.entries(PLACES)) {
      const [id = "", step = ""] = place.split(".");
      expect(placeWords(flowRead(id), step), place).toBe(words);
    }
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

  it("asks how lately by the time that stands now, a setting's too", () => {
    expect(askWords(flowRead("day"), "told_soon")).toBe("Told in the last 4 hours?");
    expect(askWords(flowRead("day"), "in_time")).toBe("Told within 3 minutes?");
    // One day is by the day in India, so a reminder of yesterday evening is not of the last day (src/policy/flow-walk.ts).
    const reminded = [{ sent: ["tomorrow" as const], within: { days: 1 } }];
    expect(whenWords(flowRead("day"), reminded)).toBe("Reminded today");
  });

  it("counts in the list's short line the starts it doesn't name", () => {
    const more = (id: string) => Number(/ (\d+) more$/.exec(startsWords({ id, starts: [] }))?.[1]);
    expect(more("payments") + 2).toBe(flowRead("payments").definition.starts.length);
    expect(more("moves") + 3).toBe(flowRead("moves").definition.starts.length);
  });

  it("counts none, one and several", () => {
    expect([0, 1, 2].map((clients) => flows.inItNow(clients, 0))).toEqual([
      "0 clients in it now",
      "1 client in it now",
      "2 clients in it now",
    ]);
    expect(flows.inItNow(6, 5)).toBe("6 clients in it now, 5 on an older version");
    expect([0, 1, 2].map(drawers.clients)).toEqual(["0 clients", "1 client", "2 clients"]);
    expect([steps.reaches(0, 0), steps.reaches(1, 0), steps.reaches(0, 1), steps.reaches(2, 2)]).toEqual([
      "Nothing sent",
      "1 message",
      "1 call",
      "2 messages, 2 calls",
    ]);
    expect([1, 3].map(flowPage.stepCount)).toEqual(["1 step", "3 steps"]);
    expect([1, 3].map((many) => flowPage.tries(many, "10 am to 7 pm"))).toEqual([
      "Up to 1 try, 10 am to 7 pm",
      "Up to 3 tries, 10 am to 7 pm",
    ]);
  });

  it.each([
    ["its own, inside those in Settings", { opens: 540, closes: 1260 }, "10 am to 7 pm"],
    ["cut at both ends", { opens: 690, closes: 1080 }, "11:30 am to 6 pm"],
    ["none, where the two never meet", { opens: 1140, closes: 1260 }, "outside call hours"],
  ])("says the hours a call can really go: %s", (_case, call_hours, words) => {
    const call = {
      ...{ id: "call", kind: "call", script: { en: "", hi: "" }, asks: [], tries: 3 },
      ...{ late: "any", hours: { from: 10, to: 19 }, next: "end" },
    } as unknown as Parameters<typeof callHoursWords>[1];
    expect(callHoursWords({ ...flowRead("after"), call_hours }, call)).toBe(words);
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

  it("says all a flow is for, as all of it must be true of someone", () => {
    const flow = flowRead("after");
    const only_for = ["lead" as const, "own_patch" as const, { came_by: "link-one" }];
    expect(whoWords({ ...flow, definition: { ...flow.definition, only_for } })).toBe(
      "Leads, they wear their own hair patch and came by a campaign link",
    );
  });
});
