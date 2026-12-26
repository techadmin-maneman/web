// Moves the clients in a flow as things change about them (docs/decisions/0440-flows-move-by-events.md): each minute
// those something was told of, and once a day everyone, which finds a change nobody told of. It moves them and sends
// nothing: a message goes from its flow's own job, at its own minute.

import { DAY_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import { holdsPlace } from "../../policy/flow-place.ts";
import { cityReminderHours } from "../cities/city-rules.ts";
import { bringBack, followVisits, settleReplaced } from "./following-visits.ts";
import { openRuns, type Which } from "./open-runs.ts";
import { closingBefore, doOpen, type FlowToRun, type Pass, type Source } from "./pass.ts";
import { allSources } from "./made-flows.ts";
import { closeRuns } from "./runs.ts";
import { figuresOf, loadFlows, type TimedFigures } from "./timed.ts";

/** How many changes a minute looks at; the next takes the rest. */
const CHANGES_PER_PASS = 200;

/**
 * How long a change is kept once it was looked at: a pass that read a run before the change was told of may write until
 * then, and is held back by it (`Stood`, ./runs.ts).
 */
const KEPT_MS = 60_000;

interface Moving {
  readonly db: D1Database;
  readonly now: Date;
  readonly log: Logger;
}

/** What a look is made with. No message is made, and the hours say only what still waits for the morning. */
const passOf = async ({ db, now, log }: Moving, figures: TimedFigures): Promise<Pass> => ({
  ...{ db, now, log },
  hours: { national: figures.reminderHour, cities: await cityReminderHours(db) },
  valueOf: figuresOf(figures),
  kinds: {},
  promotionTimes: figures.promotionTimes,
});

/** Takes a flow's runs on from where they stand, each way they are read; one walked from its start has no place to move. */
async function look(pass: Pass, flow: FlowToRun, sources: readonly Source[], which: Which): Promise<void> {
  const ways = new Map(sources.filter((source) => source.flow === flow.id).map((each) => [each.reads, each]));
  for (const source of ways.values()) {
    const runs = (await openRuns(pass, source, which)).filter(({ version }) => {
      const steps = flow.versions.get(version);
      return steps !== undefined && holdsPlace(steps);
    });
    await doOpen(pass, flow, { runs, source, serves: () => false });
    if (source.followsVisits) await followVisits(pass, flow, runs);
  }
}

/** Looks at the people something was told of, and answers how many. With nothing told it reads nothing else. */
export async function moveTold(given: Moving, figures: () => Promise<TimedFigures>): Promise<number> {
  const { db, now } = given;
  const [, waiting] = await db.batch<{ id: string; person_id: string }>([
    db.prepare("DELETE FROM flow_events WHERE looked_at <= ?1").bind(new Date(now.getTime() - KEPT_MS).toISOString()),
    db
      .prepare("SELECT id, person_id FROM flow_events WHERE looked_at IS NULL ORDER BY rowid LIMIT ?1")
      .bind(CHANGES_PER_PASS),
  ]);
  const told = waiting?.results ?? [];
  if (told.length === 0) return 0;
  const people = [...new Set(told.map((each) => each.person_id))];
  await bringBack(db, people, now, async () => passOf(given, await figures()));
  const { results: held } = await db
    .prepare(
      `SELECT DISTINCT flow_id FROM flow_runs
       WHERE person_id IN (SELECT value FROM json_each(?1)) AND ended_at IS NULL`,
    )
    .bind(JSON.stringify(people))
    .all<{ flow_id: string }>();
  const sources = held.length === 0 ? [] : await allSources(db);
  const timed = held.map((each) => each.flow_id).filter((id) => sources.some(({ flow }) => flow === id));
  if (timed.length > 0) {
    const pass = await passOf(given, await figures());
    for (const { flow } of await loadFlows(db, timed)) if (flow !== null) await look(pass, flow, sources, { people });
  }
  await db
    .prepare("UPDATE flow_events SET looked_at = ?2 WHERE id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(told.map(({ id }) => id)), now.toISOString())
    .run();
  return people.length;
}

/** Looks at everyone in every timed flow, a flow at a time, and closes what nothing could go from now, on or off. */
export async function moveAll(given: Moving, figures: TimedFigures): Promise<void> {
  const { db, now } = given;
  const pass = await passOf(given, figures);
  // The minute has had any later one, and its flow may yet start anew by it.
  await settleReplaced(db, { from: new Date(0), until: new Date(now.getTime() - DAY_MS) }, now);
  const sources = await allSources(db);
  const flows = [...new Set(sources.map(({ flow }) => flow))];
  for (const { id, flow } of await loadFlows(db, flows)) {
    if (flow !== null) await look(pass, flow, sources, "every");
    const source = sources.find((each) => each.flow === id);
    if (source === undefined) continue;
    const before = flow === null ? source.closesBefore(pass) : closingBefore(pass, flow, source);
    if (before !== null) await closeRuns(db, id, before.toISOString(), now);
  }
}
