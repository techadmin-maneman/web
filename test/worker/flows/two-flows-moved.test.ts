// The Visit day beside a flow of ops' own that a visit moved starts, whatever is done to them: each visit moved is in one
// of them alone, and is still once it is moved again (docs/decisions/0444, point 9). Everyone is made up.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { EVENING_BEFORE } from "../../../src/domain/flows/visit-day.ts";
import { aTechnician, aVisit } from "../fixtures/index.ts";
import { writeRow } from "../fixtures/rows.ts";
import { passOf as serve } from "./timed-pass.ts";
import {
  type Act,
  WALKED,
  begin,
  brought,
  later,
  listed,
  looks,
  made,
  orders,
  personAt,
  run,
  takerNow,
  taken,
  walked,
} from "./two-flows.ts";

const FLOWS = ["day", "two"];
/** Tomorrow afternoon. */
const START = 27 * 60;

async function book(who: string): Promise<void> {
  const visit = { id: `v-${who}`, person_id: who, technician_id: "t1" };
  await aVisit({ ...visit, window_start: later(START).toISOString(), first_seen_at: later(-300).toISOString() });
}

/** Moves it to an hour after where it was, at `minute`. */
async function move(who: string, times: number, minute: number): Promise<void> {
  const [was_start, now_start] = [times - 1, times].map((hours) => later(START + hours * 60).toISOString());
  const moved = { kind: "moved", notice: "free", created_at: later(minute).toISOString() } as const;
  const about = { id: `c-${String(times)}-${who}`, appointment_id: `v-${who}`, person_id: who };
  await writeRow("visit_changes", { ...about, ...moved, was_start, now_start }, {});
  await run("UPDATE appointments SET window_start = ?1 WHERE id = ?2", now_start, `v-${who}`);
}

beforeEach(async () => {
  await begin();
  await aTechnician({ id: "t1" });
  await brought("day");
});

const ACTS: readonly Act[] = [
  ["turn", "day"],
  ["turn", "two"],
  ["start", "two"],
];
const ORDERS = orders(ACTS);
const OFTEN = ["every_time", "once_a_subject"] as const;
/** Two leave the Visit day off and the other on with a start it was given since, as no three do. */
const CASES = OFTEN.flatMap((often) => [
  ...ORDERS.map(([name, order]) => [name, often, "from the first", order] as const),
  ...orders(ACTS, 2).map(([name, order]) => [name, often, "given since", order] as const),
]);

const walkOf = (order: (typeof ORDERS)[number][1], often: "every_time" | "once_a_subject") =>
  walked(order, {
    ...{ event: "visit_moved", often, flows: FLOWS },
    comes: async (who, step) => {
      await book(who);
      await move(who, 1, step * 10 + 7);
    },
    look: (step) => looks(later(step * 10 + 8)),
  });

describe("a visit moved, beside the Visit day", () => {
  it.each(ORDERS)("is in one flow alone: %s", async (_, order) => {
    await made("two", "visit_moved");
    const due = await walkOf(order, "every_time");
    await looks(later(45));
    await serve([EVENING_BEFORE], later(8 * 60));
    expect(await taken(FLOWS)).toEqual(listed(due));
  });

  it.each(CASES)("is still, once it is moved again: %s, %s, its start %s", async (_, often, start, order) => {
    await made("two", "visit_moved", { often, has: start === "from the first" });
    const due = await walkOf(order, often);
    await looks(later(45));
    const taker = await takerNow(FLOWS);
    for (const who of WALKED.slice(0, order.length + 1).map(personAt)) {
      await move(who, 2, 50);
      // Ops' own flow goes on with a visit it has; the Visit day has it again only while it is on.
      if (due.get(who) !== "two" && taker !== null) due.set(who, taker);
    }
    await looks(later(51));
    await serve([EVENING_BEFORE], later(8 * 60));
    // One the Visit day held as it went off stays open in it, and sends nothing for a time that has passed on.
    const { results } = await env.DB.prepare(
      `SELECT substr(r.person_id, 1, 1) || ': day' AS reminded FROM outbound_messages m
       JOIN flow_runs r ON r.id = m.flow_run_id WHERE r.flow_id = 'day'`,
    ).all<{ reminded: string }>();
    const has = [...(await taken(["two"])), ...results.map(({ reminded }) => reminded)];
    expect(has.toSorted()).toEqual(listed(due));
  });
});
