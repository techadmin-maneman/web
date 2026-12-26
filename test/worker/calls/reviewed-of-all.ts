// All that every team has to review and to count, for the tests of calls that are in neither.

import { env } from "cloudflare:workers";
import { callWeek, weekOf } from "../../../src/domain/calls/call-weeks.ts";
import type { TeamSeen } from "../../../src/domain/calls/calls-counted.ts";
import { callsToReview } from "../../../src/domain/calls/reviewing-calls.ts";
import { addDays, indiaDate } from "../../../src/lib/india-time.ts";

const EVERY_TEAM: readonly TeamSeen[] = ["care", "growth"].map((team) => ({ team, cities: null }));

/** How many calls wait, how many are reviewed, and how many kinds have a figure in the week of `at` or the one after. */
export async function reviewedOfAll(at: Date): Promise<{ waiting: number; reviewed: number; counted: number }> {
  const lists = [
    await callsToReview(env.DB, EVERY_TEAM, "waiting"),
    await callsToReview(env.DB, EVERY_TEAM, "reviewed"),
  ];
  const [waiting = 0, reviewed = 0] = lists.map((list) => list.calls.length);
  const first = weekOf(indiaDate(at));
  let counted = 0;
  for (const week of [first, addDays(first, 7)]) {
    const now = new Date(`${addDays(week, 8)}T12:00:00Z`);
    counted += (await callWeek(env.DB, EVERY_TEAM, { week, now })).kinds.length;
  }
  return { waiting, reviewed, counted };
}
