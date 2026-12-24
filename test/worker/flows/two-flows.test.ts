// Two flows with one start, whatever is done to them: whoever comes about after each step is in one flow alone
// (docs/decisions/0445, point 9). A visit moved is in ./two-flows-moved.test.ts, what comes with a day in
// ./two-flows-by-day.test.ts. Everyone is made up.

import { beforeEach, describe, expect, it } from "vitest";
import { AFTER_DEMO } from "../../../src/domain/flows/after-visit.ts";
import { aLead, aTechnician, aVisit } from "../fixtures/index.ts";
import { passOf as serve } from "./timed-pass.ts";
import { begin, brought, later, listed, looks, made, orders, taken, walked } from "./two-flows.ts";

beforeEach(begin);

const look = (step: number) => looks(later(step * 10 + 8));

describe("two flows with one start, whatever is done to them, have each person in one alone", () => {
  it.each(
    orders([
      ["turn", "one"],
      ["turn", "two"],
      ["start", "one"],
      ["start", "two"],
    ]),
  )("both made by ops: %s", async (_, order) => {
    const flows = ["one", "two"];
    for (const id of flows) await made(id, "number_left");
    const comes = (who: string, step: number) =>
      aLead(who, { source: "form", created_at: later(step * 10 + 7).toISOString() });
    const due = await walked(order, { event: "number_left", flows, comes, look });
    await looks(later(45));
    expect(await taken(flows)).toEqual(listed(due));
  });

  it.each(
    orders([
      ["turn", "after"],
      ["turn", "two"],
      ["start", "two"],
    ]),
  )("one brought by a release: %s", async (_, order) => {
    const flows = ["after", "two"];
    await aTechnician({ id: "t1" });
    await brought("after");
    await made("two", "demo_done");
    const comes = (who: string, step: number) =>
      aVisit({
        ...{ person_id: who, type: "consultation", status: "completed", technician_id: "t1" },
        ...{ window_start: later(-120).toISOString(), synced_at: later(step * 10 + 7).toISOString() },
      });
    const due = await walked(order, { event: "demo_done", flows, comes, look });
    await looks(later(45));
    await serve([AFTER_DEMO], later(8 * 60));
    expect(await taken(flows)).toEqual(listed(due));
  });
});
