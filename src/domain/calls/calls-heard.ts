// The calls made to us that we have heard of (docs/decisions/0471-what-a-call-to-us-comes-to.md), by looks through the
// provider's own list. Each is one row until ./settling-calls.ts has read what came of it, and some days after, so that
// hearing of it again never keeps it twice.

import type { CallBudget } from "../../lib/call-budget.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../../lib/durations.ts";
import type { Rows } from "../../lib/rows.ts";
import type { Logger } from "../../log.ts";
import { ANSWERS_OUR_LINE } from "../../policy/call-kinds.ts";
import { TASK_LAPSE_DAYS } from "../../policy/tasks.ts";
import type { CallingProvider, CallsAsked } from "../../providers/calling/index.ts";

import { letGoOfTold } from "./late-yeses.ts";

export type HeardRow = Rows["calls_to_us"];

interface Heard {
  readonly provider: string;
  /** The provider's ID of the call. */
  readonly id: string;
  /** Null where none is shown, or it is one of our own. */
  readonly mobileE164: string | null;
  /** When it was, as the provider lists it. */
  readonly at: Date;
  /** When we found it, which how long it is read for counts from. */
  readonly heardAt: Date;
  /** When what came of it is first read. */
  readonly askAt: Date;
}

/** Whether anybody was erased, or gave up a number, at `from` or since: a call with no number written down by then may be theirs. */
export const letGoSinceSql = (from: string): string =>
  `(EXISTS (SELECT 1 FROM people gone WHERE gone.erased_at >= ${from} AND gone.merged_into IS NULL)
     OR EXISTS (SELECT 1 FROM audit_log l WHERE l.at >= ${from} AND l.action IN ('client.number_remove', 'number_change.decide')))`;

/**
 * Writes a call down once, and gives our ID of it. Heard of again while it is open, it has the number if it had none, and is
 * read the sooner; once it is settled nothing is written or given.
 */
export const heardOf = (db: D1Database, { provider, id, mobileE164, at, heardAt, askAt }: Heard): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO calls_to_us (id, provider, provider_call_id, mobile_e164, kind_version, heard_at, ask_at, began_at, maybe_erased)
       VALUES (?1, ?2, ?3, ?4, (SELECT kind_version FROM call_agents WHERE provider = ?2 AND kind_id = ?5), ?6, ?7, ?8,
         ${letGoSinceSql("?8")})
       ON CONFLICT (provider, provider_call_id) DO UPDATE SET mobile_e164 = COALESCE(mobile_e164, excluded.mobile_e164),
         maybe_erased = IIF(mobile_e164 IS NULL, MAX(maybe_erased, excluded.maybe_erased), maybe_erased),
         ask_at = MIN(COALESCE(ask_at, excluded.ask_at), excluded.ask_at)
       WHERE settled_at IS NULL RETURNING id`,
    )
    .bind(
      ...[crypto.randomUUID(), provider, id, mobileE164, ANSWERS_OUR_LINE],
      ...[heardAt, askAt, at].map((when) => when.toISOString()),
    );

/** The furthest back a list is looked through, and how long before the last look the next begins: one may be listed late. */
const LOOKED_BACK_MS = 7 * DAY_MS;
const AGAIN_MS = 15 * MINUTE_MS;
/** The most one look takes in, and the first does: whatever is behind is caught up a day a look. */
const ONE_LOOK_MS = DAY_MS;
/** How many times a stretch that lists more than MOST_PAGES is halved in one look. */
const HALVED_AT_MOST = 2;
/** How long a settled call's row stays: longer than any look back, and one left to Care for as long as its task. */
const KEPT_MS = 2 * LOOKED_BACK_MS;
const KEPT_FOR_CARE_MS = TASK_LAPSE_DAYS * DAY_MS;
/** For how long the list may not be gone through before somebody is told. */
const TOLD_AFTER_MS = HOUR_MS;
/** The most pages of one look, 250 calls. */
const MOST_PAGES = 5;

interface Looking {
  readonly db: D1Database;
  readonly provider: CallingProvider;
  readonly budget: CallBudget;
  readonly now: Date;
  readonly log: Logger;
  /** Whether a number is one of our own, which is nobody's. */
  readonly isOurs: (mobileE164: string) => boolean;
}

/** Writes down the calls the provider lists from one time to another: `more` where there are more than one look reads. */
async function lookedThrough(
  { db, provider, budget, now, log, isOurs }: Looking,
  stretch: Omit<CallsAsked, "page">,
): Promise<"all" | "more" | "not_said"> {
  for (let page = 1; page <= MOST_PAGES; page += 1) {
    const listed = budget.spend(1) ? await provider.heard({ ...stretch, page }) : null;
    if (listed === null) return "not_said";
    if (listed.unread > 0) log.error("calls_to_us_listed_unread", { count: listed.unread });
    const heard = listed.calls.map(({ id, mobileE164, at }) =>
      heardOf(db, {
        ...{ provider: provider.name, id, at, heardAt: now, askAt: now },
        mobileE164: mobileE164 !== null && isOurs(mobileE164) ? null : mobileE164,
      }),
    );
    if (heard.length > 0) await db.batch(heard);
    if (!listed.hasMore) return "all";
  }
  return "more";
}

/** Up to when every call the provider lists `from` then on is written down now; null where that is not known. */
async function lookedUpTo(looking: Looking, agent: string, from: Date): Promise<Date | null> {
  const whole = Math.min(looking.now.getTime() - from.getTime(), ONE_LOOK_MS);
  for (let halved = 0; halved <= HALVED_AT_MOST; halved += 1) {
    const to = new Date(from.getTime() + whole / 2 ** halved);
    const looked = await lookedThrough(looking, { agent, from, to });
    if (looked === "all") return to;
    if (looked === "not_said") return null;
  }
  return null;
}

/** Forgets since when the list could not be gone through, where there is nothing to list or nobody to ask. */
export async function notLooked(db: D1Database): Promise<void> {
  await db.prepare("UPDATE call_agents SET not_listed_since = NULL WHERE not_listed_since IS NOT NULL").run();
}

/** Lets go of the rows of calls settled long ago. */
export async function letGoOfCalls(db: D1Database, now: Date): Promise<void> {
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  await db.batch([
    letGoOfTold(db, now),
    db
      .prepare("DELETE FROM calls_to_us WHERE settled_at < ?1 AND (maybe_erased = 0 OR settled_at < ?2)")
      .bind(ago(KEPT_MS), ago(KEPT_FOR_CARE_MS)),
  ]);
}

/**
 * Looks through the provider's list for calls we have not heard of. What it got to is kept only where it went through all
 * of it and further: `failing` once it has not for an hour, from the first look that did not. Null where no agent answers our
 * line, so there is nothing to list.
 */
export async function lookForCalls(looking: Looking): Promise<"looked" | "later" | "failing" | null> {
  const { db, provider, now, log } = looking;
  const agent = await db
    .prepare("SELECT agent_id, heard_to, not_listed_since FROM call_agents WHERE provider = ?1 AND kind_id = ?2")
    .bind(provider.name, ANSWERS_OUR_LINE)
    .first<Pick<Rows["call_agents"], "agent_id" | "heard_to" | "not_listed_since">>();
  if (typeof agent?.agent_id !== "string") return null;
  const { heard_to: heardTo, not_listed_since: failedSince } = agent;
  // Before the first look that gets through, each begins where the first of them did.
  const first = (failedSince === null ? now.getTime() : Date.parse(failedSince)) - ONE_LOOK_MS;
  const last = heardTo === null ? first : Date.parse(heardTo) - AGAIN_MS;
  const from = new Date(Math.max(last, now.getTime() - LOOKED_BACK_MS));
  const to = await lookedUpTo(looking, agent.agent_id, from);
  // Half a stretch may end where the last look did or before it, as each begins before that.
  const isFurther = to !== null && (heardTo === null || to > new Date(heardTo) || to >= now);
  if (!isFurther) {
    log.warn("calls_to_us_not_listed");
    await db
      .prepare(
        `UPDATE call_agents SET not_listed_since = ?3 WHERE provider = ?1 AND kind_id = ?2 AND not_listed_since IS NULL`,
      )
      .bind(provider.name, ANSWERS_OUR_LINE, now.toISOString())
      .run();
    return failedSince !== null && now.getTime() - Date.parse(failedSince) >= TOLD_AFTER_MS ? "failing" : "later";
  }
  await db
    .prepare(
      `UPDATE call_agents SET heard_to = MAX(COALESCE(heard_to, ''), ?3), not_listed_since = NULL
       WHERE provider = ?1 AND kind_id = ?2 AND agent_id = ?4`,
    )
    .bind(provider.name, ANSWERS_OUR_LINE, to.toISOString(), agent.agent_id)
    .run();
  return "looked";
}

/**
 * That somebody on no record said no, on this call, to messages about a visit: the latest time they did. Nothing is put back
 * on the call of somebody erased since: it has no number, and is on nobody's record.
 */
export const noToMessages = (db: D1Database, callId: string, at: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE calls_to_us SET no_messages_at = MAX(COALESCE(no_messages_at, ''), ?2)
       WHERE id = ?1 AND (mobile_e164 IS NOT NULL OR EXISTS (SELECT 1 FROM calls WHERE calls.id = calls_to_us.id))`,
    )
    .bind(callId, at.toISOString());
