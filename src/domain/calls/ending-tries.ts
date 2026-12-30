// What each try came to (docs/decisions/0467-a-change-is-tried-first.md), read from the provider by the minute's job, and
// by the console while its drawer is open. Whichever is first writes it, and nothing changes it after. It is a part one of
// the team plays, so whoever is heard on it is scored, and a wish on it not to be called stops nothing.

import type { CallBudget } from "../../lib/call-budget.ts";
import { DAY_MS, MINUTE_MS } from "../../lib/durations.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Logger } from "../../log.ts";
import { firstScored } from "../../policy/call-reviews.ts";
import { answersOf, isUnanswered, keptNote } from "../../policy/calls.ts";
import type { CallingProvider, EndedCall } from "../../providers/calling/index.ts";
import { shapeOf } from "./call-kinds.ts";
import { referenceOfTry } from "./ringing-tries.ts";

/** How long one whose ring was not answered is looked for, and how long one that rings is read for. */
const LOOKED_FOR_MS = 10 * MINUTE_MS;
const READ_FOR_MS = DAY_MS;
/** The most one minute reads. */
const AT_ONCE = 20;

type OpenTry = Pick<
  Rows["call_tries"],
  | "id"
  | "shape"
  | "worked"
  | "moves_too"
  | "staff"
  | "provider"
  | "agent_id"
  | "provider_call_id"
  | "state"
  | "placed_at"
>;
const OPEN_TRY = "id, shape, worked, moves_too, staff, provider, agent_id, provider_call_id, state, placed_at";

/** One of a kind's that rings, to be read while somebody waits for it; null where it does not. */
export const openTry = (db: D1Database, kind: string, id: string): Promise<OpenTry | null> =>
  db
    .prepare(`SELECT ${OPEN_TRY} FROM call_tries WHERE id = ?1 AND kind_id = ?2 AND state = 'calling'`)
    .bind(id, kind)
    .first<OpenTry>();

interface Following {
  readonly db: D1Database;
  /** Null while calls are off: one open is given up in its time all the same. */
  readonly provider: CallingProvider | null;
  readonly budget: CallBudget;
  readonly now: Date;
  readonly log: Logger;
}

/** Looks for one whose ring was not answered among the calls the provider has. One of several it may be is not guessed at. */
async function findIt({ db }: Following, provider: CallingProvider, trial: OpenTry, agent: string): Promise<boolean> {
  const mobile = await db
    .prepare("SELECT mobile_e164 FROM staff WHERE email = ?1")
    .bind(trial.staff)
    .first<string | null>("mobile_e164");
  const lost = { reference: referenceOfTry(trial.id), agent, placedAt: new Date(trial.placed_at) };
  const [id, ...others] = (await provider.find({ ...lost, mobileE164: mobile ?? "" })) ?? [];
  if (id === undefined || others.length > 0) return false;
  const { meta } = await db
    .prepare(
      `UPDATE OR IGNORE call_tries SET state = 'calling', provider_call_id = ?2 WHERE id = ?1 AND state = 'placing'`,
    )
    .bind(trial.id, id)
    .run();
  return meta.changes === 1;
}

/** Writes down what one came to: a score where they spoke and a line was answered or a rule broken. */
async function endIt({ db, now }: Following, trial: OpenTry, ended: EndedCall): Promise<void> {
  const shape = shapeOf(trial);
  const isNobody = isUnanswered(ended);
  const first = isNobody ? null : firstScored(shape, ended.scored);
  const scored = typeof first?.score === "number" ? first : null;
  const spoken = scored === null ? "not_scored" : "scored";
  const state = isNobody ? "nobody" : spoken;
  await db
    .prepare(
      `UPDATE call_tries SET state = ?2, ended_at = ?3, seconds = ?4, score = ?5, scored = ?6, found = ?7, transcript = ?8,
         note = ?9, cost_cents = ?10 WHERE id = ?1 AND state = 'calling'`,
    )
    .bind(
      ...[trial.id, state, now.toISOString(), ended.seconds],
      ...[scored?.score ?? null, scored === null ? null : JSON.stringify(scored.kept)],
      ...(isNobody
        ? [null, null, null]
        : [
            JSON.stringify(answersOf(shape.finds, ended.answers)),
            JSON.stringify(ended.transcript),
            keptNote(ended.note),
          ]),
      ended.costCents ?? null,
    )
    .run();
}

/** Reads one that is open, and writes what it came to, or that nobody can say, once that is so. */
export async function followTry(following: Following, trial: OpenTry): Promise<void> {
  const { db, provider, budget, now, log } = following;
  const age = now.getTime() - Date.parse(trial.placed_at);
  const { provider_call_id: call, agent_id: agent } = trial;
  // One that another provider placed can be asked of nobody here.
  if (provider !== null && provider.name === trial.provider && (call ?? agent) !== null) {
    if (!budget.spend(1)) return;
    if (call !== null) {
      // One whose reading fails is read again, and given up in its time as any other.
      const came = await provider.read(call, shapeOf(trial)).catch((error: unknown) => {
        log.error("call_try_failed", { try: trial.id, error });
        return { state: "unread" } as const;
      });
      const isOurs = came.state === "ended" && [null, referenceOfTry(trial.id)].includes(came.reference);
      if (isOurs) {
        await endIt(following, trial, came);
        return;
      }
      if (came.state === "ended") log.error("call_try_not_ours", { try: trial.id });
    } else if (agent !== null && (await findIt(following, provider, trial, agent))) return;
  }
  if (age < (call === null ? LOOKED_FOR_MS : READ_FOR_MS)) return;
  await db
    .prepare("UPDATE call_tries SET state = 'not_known', ended_at = ?2 WHERE id = ?1 AND state = ?3")
    .bind(trial.id, now.toISOString(), trial.state)
    .run();
}

/** The minute's work: every try still open, the first placed first. One that fails holds up no other. */
export async function followTries(following: Following): Promise<void> {
  const { results } = await following.db
    .prepare(
      `SELECT ${OPEN_TRY} FROM call_tries WHERE state IN ('placing', 'calling') ORDER BY placed_at LIMIT ${String(AT_ONCE)}`,
    )
    .all<OpenTry>();
  for (const trial of results) {
    try {
      await followTry(following, trial);
    } catch (error) {
      following.log.error("call_try_failed", { try: trial.id, error });
    }
  }
}
