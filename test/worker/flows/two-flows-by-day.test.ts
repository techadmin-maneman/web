// Next service beside a flow of ops' own that a service due starts, whatever is done to them, and once ops bring its
// reminder nearer the day after that: each client is reminded by one of them alone (docs/decisions/0444, point 9). Everyone
// is made up.

import { beforeEach, describe, expect, it } from "vitest";
import { NEXT_SERVICE } from "../../../src/domain/flows/next-service.ts";
import { aVisit } from "../fixtures/index.ts";
import { FIGURES, passOf as serve } from "./timed-pass.ts";
import {
  type Act,
  begin,
  brought,
  later,
  looks,
  made,
  orders,
  personAt,
  run,
  taken,
  WALKED,
  walked,
} from "./two-flows.ts";

const FLOWS = ["next", "two"];
const DAY = 24 * 60;
const EVERY = 14;
const { reminder_before_due: BEFORE } = FIGURES.nextVisitDays;

/** Both flows' look at 13:17 UTC, a while after the reminder's hour, `day` days in. */
async function look(day: number, before = BEFORE): Promise<void> {
  const at = later(day * DAY + 6 * 60 + 47);
  const figures = { ...FIGURES, nextVisitDays: { ...FIGURES.nextVisitDays, reminder_before_due: before } };
  await looks(at, figures);
  await serve([NEXT_SERVICE], at, { figures });
}

beforeEach(async () => {
  await begin();
  await run("UPDATE people SET service_every_days = ?1", EVERY);
  // Each due so that their reminder's day is that of their step.
  for (const step of WALKED) {
    const done = later((step + BEFORE - EVERY) * DAY - 90).toISOString();
    await aVisit({ person_id: personAt(step), status: "completed", window_start: done, synced_at: done });
  }
  await brought("next");
});

const ACTS: readonly Act[] = [
  ["turn", "next"],
  ["turn", "two"],
  ["start", "two"],
];

describe.each([
  ["from the first", true, orders(ACTS)],
  // Two leave Next service off and the other on with a start it was given since, as no three do.
  ["once it is given that start", false, [...orders(ACTS, 2), ...orders(ACTS)]],
])("Next service and a flow of ops' own a service due starts, %s", (_, has, all) => {
  it.each(all)("have each client in one alone, their reminder's day moved since: %s", async (_name, order) => {
    await made("two", "service_due", { has });
    /** Who may have each: Next service counts the day from its start, before the step, and ops' own from the hour, after. */
    const either = new Map<string, readonly string[]>();
    await walked(order, {
      ...{ event: "service_due", flows: FLOWS, apart: DAY, look },
      comes: (who, step, { before, after }) => {
        const may = [...(before === "next" || step === 0 ? ["next"] : []), ...(after === null ? [] : [after])];
        if (may.length > 0) either.set(who.slice(0, 1), may);
        return Promise.resolve();
      },
    });
    await look(order.length);
    for (const day of [4, 6]) await look(day, BEFORE - 3);
    const took = Map.groupBy(await taken(FLOWS), (each) => each.slice(0, 1));
    expect([...took.values()].filter((each) => each.length > 1)).toEqual([]);
    for (const [who, may] of either) expect(may.map((flow) => `${who}: ${flow}`)).toContain(took.get(who)?.[0]);
  });
});
