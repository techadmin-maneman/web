// Monday morning's line on each kind of AI call that had one last week (docs/decisions/0465-calls-reviewed.md), to the
// team that reviews it. It says the kind by its ID, as its name is what staff typed, and nothing said on a call.

import { ALERT_WORDS } from "../config/alert-words.ts";
import { listCallKinds } from "../domain/calls/call-kinds.ts";
import { callWeek, thisWeek } from "../domain/calls/call-weeks.ts";
import { addDays } from "../lib/india-time.ts";
import { callWeekKey } from "../policy/alerts.ts";
import { TEAMS } from "../policy/call-kinds.ts";
import type { CronContext, CronJob } from "./cron.ts";

/** The line of the week before closes as this one is told, whichever team had the kind then. */
async function callWeekJob({ env, deps }: CronContext): Promise<void> {
  const now = deps.now();
  const week = addDays(thisWeek(now), -7);
  const all = await listCallKinds(env.DB);
  await deps.resolveAlert(...all.flatMap(({ id }) => TEAMS.map((team) => callWeekKey(team, id, addDays(week, -7)))));
  for (const team of TEAMS) {
    const { kinds } = await callWeek(env.DB, [{ team, cities: null }], { week, now });
    for (const { id: kind, placed, answered, score, broken } of kinds) {
      await deps.alertOnce({
        key: callWeekKey(team, kind, week),
        message: ALERT_WORDS.call_week({ kind, placed, answered, score, broken }),
        link: `/calls/weeks/${kind}?week=${week}`,
      });
    }
  }
}

export const CALL_WEEK_JOBS: readonly CronJob[] = [
  { name: "call_week", needs: "nothing", every: 60, at: 28, slot: { hour: 9, weekday: 1 }, run: callWeekJob },
];
