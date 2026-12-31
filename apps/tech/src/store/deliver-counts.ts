// The one writer of the consumables step to the outbox (./counts.ts). A step already waiting there is never replaced,
// so newer counts wait beside it and follow once it has left. Each look reads the outbox and the record afresh, the
// outbox first: a step that lands between the two is then seen as still there, and looked at again when it goes.

import { ALREADY_CLOSED } from "../api.ts";
import {
  byCode,
  type Counts,
  dropGiven,
  isAskedAgain,
  isAsSent,
  isItemRefused,
  keepDeleted,
  keepGiven,
  keptCounts,
  sameCounts,
} from "./counts.ts";
import { sameHands } from "./db.ts";
import { correct, events, forget, queue, replay, replayInTurn, type Queued } from "./outbox.ts";
import type { CountsGiven, VisitCounts } from "./records.ts";
import { settled, stillFor } from "./settled.ts";
import { uuidv7 } from "./uuidv7.ts";

/** How long a turn waits for another window's: that window may be asleep, and never let go. */
const LOCK_PATIENCE_MS = 2_000;

/** A turn over every window of the app. A browser that has no locks, or gives none in time, goes without. */
async function overWindows<T>(work: () => Promise<T>): Promise<T> {
  const begun: Promise<T>[] = [];
  const waited = new AbortController();
  const timer = setTimeout(() => {
    waited.abort();
  }, LOCK_PATIENCE_MS);
  try {
    await navigator.locks.request("mm-tech-counts", { signal: waited.signal }, () => {
      const mine = work();
      begun.push(mine);
      return mine;
    });
  } catch {
    // Not given, or the work itself failed: which is told below.
  } finally {
    clearTimeout(timer);
  }
  return begun[0] ?? work();
}

let line: Promise<unknown> = Promise.resolve();

/** One turn after another in this window; one that fails holds back none after it. */
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const mine = line.then(() => overWindows(work));
  line = mine.catch(() => undefined);
  return mine;
}

const stepsIn = (queued: readonly Queued[], jobId: string): Queued[] =>
  queued.filter((event) => event.job_id === jobId && event.kind === "consumables");

/** Whether a press puts a stopped step right: one refused or stuck, or one after the close that ops sent back since. */
const isPutRight = (event: Queued, visit: VisitCounts): boolean =>
  event.state === "refused" || (event.state === "superseded" && event.note === ALREADY_CLOSED && isAskedAgain(visit));

/** Brings the outbox to the visit's last counts, as far as it may now. Answers whether it wrote to the outbox. */
async function deliver(jobId: string, theirs: () => boolean, isPress: boolean): Promise<boolean> {
  let hasWritten = false;
  for (;;) {
    const steps = stepsIn(await events(), jobId);
    const visit = (await keptCounts())[jobId] ?? {};
    const { given } = visit;
    stillFor(theirs);
    if (given === undefined) return hasWritten;

    const last = steps.at(-1);
    const stopped = isPress && !hasWritten ? steps.find((event) => isPutRight(event, visit)) : undefined;
    if (stopped !== undefined) {
      // The same counts go as they were written, so a stuck step keeps its event ID.
      await correct(stopped.seq, sameCounts(stopped.body, given.body) ? stopped.body : given.body);
    } else if (last === undefined && !isAsSent(visit)) {
      await queue("consumables", jobId, given.body, given.starts_at);
    } else {
      const isThere = last === undefined || (last.state === "waiting" && sameCounts(last.body, given.body));
      if (isThere) await dropGiven(jobId, given, theirs);
      return hasWritten;
    }
    hasWritten = true;
  }
}

/** A round of its own once the one under way has ended: that one may have looked at the outbox for the last time. */
async function sendSoon(): Promise<void> {
  await replay().catch(() => undefined);
  replayInTurn();
}

/** The counts a press of Next gives: kept first, then sent on. It fails where the phone could not keep them. */
export async function giveCounts(jobId: string, given: Omit<CountsGiven, "press">): Promise<void> {
  const theirs = sameHands();
  await settled();
  const hasWritten = await inOrder(async () => {
    await keepGiven(jobId, { ...given, press: uuidv7() }, theirs);
    return deliver(jobId, theirs, true);
  });
  if (hasWritten) void sendSoon();
}

/** Looks at every visit with counts still to go: as the app opens, and whenever the outbox changes. */
export async function deliverCounts(): Promise<void> {
  const theirs = sameHands();
  const waiting = Object.entries(await keptCounts()).filter(([, { given }]) => given !== undefined);
  for (const [jobId] of waiting) {
    const hasWritten = await inOrder(() => deliver(jobId, theirs, false)).catch(() => false);
    if (hasWritten) void sendSoon();
  }
}

/** Deletes a visit's unsent work, the counts still to go first: where those cannot be let go, nothing is deleted. */
export async function deleteWork(jobId: string): Promise<void> {
  const theirs = sameHands();
  await inOrder(async () => {
    await keepDeleted(jobId, stepsIn(await events(), jobId).at(-1), theirs);
    await forget(jobId);
  });
}

/** What the step opens on, and what this visit has already taken from the kit. */
export interface LastCounts {
  /** The last counts given, on their way or landed; null where this phone sent none. */
  readonly last: Counts | null;
  readonly landed: Counts | null;
  /** The codes among `last` the API may not know, since it refused an item: one of them no longer offered is not sent. */
  readonly doubted: readonly string[];
  /** What the visit expected as they were given; null where this phone does not know. */
  readonly expected: readonly string[] | null;
}

export async function lastCounts(jobId: string): Promise<LastCounts> {
  const step = stepsIn(await events(), jobId).at(-1);
  const { given, sent, expected = null } = (await keptCounts())[jobId] ?? {};
  const landed = sent?.body ?? null;
  const last = given?.body ?? (step?.body as Counts | undefined) ?? landed;
  const isRefused = step === undefined ? sent?.refused === true : isItemRefused(step);
  // One that landed is known to the API, and ops cannot delete it.
  const known = byCode(sent?.unsure === true ? null : landed);
  const doubted = isRefused ? [...byCode(last).keys()].filter((code) => !known.has(code)) : [];
  return { last, landed, expected, doubted };
}
