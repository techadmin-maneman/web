// One day's jobs: from the API when there is signal, from the phone when there
// is none. The list the API answers is kept, so the next basement opens on it,
// and whatever the phone no longer needs is let go of at the same moment.
//
// The phone's copy stands in while the API's answer is on its way, so a slow
// network opens on it at once, and when the API cannot be reached. Any other
// answer is the API's: a 401 ends the session, and App wipes the phone
// (apps/tech/src/App.tsx); a 404 says the job is not this technician's. Showing
// what the phone kept after either would show what the API has just refused. A visit refused since a page last read is
// taken off what the page draws (../store/refused.ts).

import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { api, unreachable, type Job, type JobSummary, type VisitToFix } from "../api.ts";
import {
  forgetOld,
  keepDay,
  keepJob,
  keepToFix,
  keptDay,
  keptDaySettled,
  keptJob,
  keptJobs,
  keptLetGo,
  keptNames,
  keptToFix,
  asLanded,
  landedSince,
  landings,
  type HeldJob,
} from "../store/jobs.ts";
import { sameHands } from "../store/db.ts";
import { unsentJobs } from "../store/outbox.ts";
import { givenBackCount, isRefused, notRefused, onRefused, refusedNow } from "../store/refused.ts";
import { useStill } from "./still.ts";
import type { useOutbox } from "./useOutbox.ts";
import { todayInIndia } from "./when.ts";

interface Failed {
  readonly state: "failed";
  /** The API's ID for the call that failed, for the technician to quote; null when nothing answered. */
  readonly requestId: string | null;
  /** The API says the job is not this technician's, or no longer exists: trying again cannot help. */
  readonly gone: boolean;
}

export type KeptLoad<T> =
  | { readonly state: "loading" }
  | Failed
  /**
   * `fromPhone` is true when this is what the phone kept, not what the API just said. `settled`, for a day, is false
   * while its visits may still be given to the technician the evening before, as the API said when last asked.
   * `sentBack`, for a day the API just answered, is the visits with steps ops sent back.
   */
  | {
      readonly state: "loaded";
      readonly value: T;
      readonly fromPhone: boolean;
      readonly settled?: boolean;
      readonly sentBack?: readonly VisitToFix[];
    };

const failed = (requestId: string | null, gone = false): Failed => ({ state: "failed", requestId, gone });

/** Lets go of whatever the phone no longer needs, now that a fresh day says what that is. */
async function forgetStale(): Promise<void> {
  await forgetOld(todayInIndia(), await unsentJobs());
}

// In both loads, keeping is for the next basement: a phone with no room to keep
// an answer (App says so) still shows it now, so a failed keep is let pass.

/**
 * How long a day's answer waits to be kept before it is shown: kept first, since Today reads what was kept beside it,
 * and no longer than this, since the phone's store can stop.
 */
const KEEP_WAIT_MS = 1_000;

const waitOver = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, KEEP_WAIT_MS);
  });

/** Keeps a day's answer, for as long as the phone is whose it was asked for (`theirs`): a sign-out leaves none of it. */
async function keepAnswer(
  date: string,
  day: {
    readonly jobs: readonly JobSummary[];
    readonly settled: boolean;
    readonly sent_back: readonly VisitToFix[];
  },
  theirs: () => boolean,
): Promise<void> {
  const keeping = [() => keepDay(date, day.jobs, day.settled), () => keepToFix(day.sent_back), forgetStale];
  for (const keep of keeping) if (theirs()) await keep().catch(() => undefined);
}

/** The API's answer, asked for again where a write of one of its jobs landed while it was out: it may be from before. */
async function sinceLandings<A>(
  ask: () => Promise<A>,
  jobsOf: (answer: A) => readonly string[],
  /** Which stands, of the second answer and the first, asked for when `asked` writes had landed. */
  either: (second: A, first: A, asked: number) => A = (second) => second,
): Promise<A> {
  const asked = landings();
  const answer = await ask();
  const before = landings() > asked && jobsOf(answer).some((id) => landedSince(asked, id));
  if (!before) return answer;
  return either(await sinceLandings(ask, jobsOf, either), answer, asked);
}

type DayAnswer = Awaited<ReturnType<typeof api.jobs>>;

/**
 * The day's first answer where the second is none: newer than the list the phone kept, but for the writes that landed
 * since, which are laid over it.
 */
const eitherDay = (second: DayAnswer, first: DayAnswer, asked: number): DayAnswer =>
  !second.ok && unreachable(second) && first.ok
    ? { ...first, body: { ...first.body, jobs: asLanded(asked, first.body.jobs) } }
    : second;

export async function loadDay(date: string): Promise<KeptLoad<readonly JobSummary[]>> {
  const theirs = sameHands();
  const answer = await sinceLandings(
    () => api.jobs(date),
    (day) => (day.ok ? day.body.jobs.map((job) => job.id) : []),
    eitherDay,
  );
  if (answer.ok) {
    const { jobs, settled, sent_back: sentBack } = answer.body;
    await Promise.race([keepAnswer(date, answer.body, theirs), waitOver()]);
    return { state: "loaded", value: jobs, fromPhone: false, settled, sentBack };
  }
  if (!unreachable(answer)) return failed(answer.requestId);
  const kept = await keptDay(date).catch(() => null);
  if (kept === null) return failed(answer.requestId);
  const settled = await keptDaySettled(date).catch(() => true);
  return { state: "loaded", value: kept, fromPhone: true, settled };
}

/** How long a card just fetched counts as fresh to keep: going back to Today does not fetch every card again. */
const CARD_FRESH_MS = 60_000;

/** When each card was last fetched, by job. */
const cardFetchedAt = new Map<string, number>();

/** A card from the API. Today's fetch and the job's own screen's, out together, are one call (../api.ts). */
async function fetchCard(id: string): ReturnType<typeof api.job> {
  const answer = await sinceLandings(
    () => api.job(id),
    (card) => (card.ok ? [id] : []),
  );
  if (answer.ok) cardFetchedAt.set(id, Date.now());
  return answer;
}

/**
 * A card the API answered, keeping a one visit's choice and its latest ask the phone saw land: an answer to a read
 * sent before the piece step or the ask landed never takes either back (docs/decisions/0271-the-technician-follow-ups.md;
 * ADR 0358). Each ask counts up, so the one asked more times is the later.
 */
async function withLanded(card: Job): Promise<Job> {
  if (!card.one_visit) return card;
  const kept = await keptJob(card.id).catch(() => null);
  if (kept === null) return card;
  const fit = card.fit_approval;
  // A card kept by a build before the approval was on it has none.
  const landed = kept.fit_approval ?? null;
  const later = landed !== null && (fit === null || landed.asks > fit.asks);
  return {
    ...card,
    client_choice: card.client_choice ?? kept.client_choice,
    fit_approval: later ? landed : fit,
  };
}

export async function loadJob(id: string): Promise<KeptLoad<Job>> {
  const theirs = sameHands();
  const answer = await fetchCard(id);
  if (answer.ok) {
    const card = await withLanded(answer.body);
    // Kept for a basement; the screen does not wait for it.
    if (theirs()) keepJob(card).catch(() => undefined);
    return { state: "loaded", value: card, fromPhone: false };
  }
  const kept = unreachable(answer) ? await keptJob(id).catch(() => null) : null;
  return kept === null ? failed(answer.requestId, isRefused(id)) : { state: "loaded", value: kept, fromPhone: true };
}

/** A load that throws, as a store that would not open can, fails as one nothing answered. */
function useKept<T>(load: () => Promise<KeptLoad<T>>, watch: unknown = null): readonly [KeptLoad<T>, () => void] {
  const [settled, retry] = useAsync(load, watch);
  const loaded = useMemo((): KeptLoad<T> => {
    if (settled.state === "pending") return { state: "loading" };
    return settled.state === "failed" ? failed(null) : settled.value;
  }, [settled]);
  return [loaded, retry];
}

/** What the phone kept, shown while the API's answer is on its way; the answer, refusal or not, then stands. */
function useKeptFirst<T>(
  readKept: () => Promise<T | null>,
  load: () => Promise<KeptLoad<T>>,
  watch: unknown,
): readonly [KeptLoad<T>, () => void] {
  const [loaded, retry] = useKept(load, watch);
  const kept = valueOr(useAsync(readKept, watch)[0], null);
  const shown = useMemo(
    (): KeptLoad<T> =>
      loaded.state === "loading" && kept !== null ? { state: "loaded", value: kept, fromPhone: true } : loaded,
    [loaded, kept],
  );
  return [shown, retry];
}

/** The visits the API has refused, as they were when a Safety sheet opened over the page. */
export function useRefused(): ReadonlySet<string> {
  const now = useSyncExternalStore(onRefused, refusedNow);
  return useStill(now, now);
}

/** A day's jobs; `watch` reads them again when it changes, the last answer standing while it does. */
export function useDay(date: string, watch: unknown = null): readonly [KeptLoad<readonly JobSummary[]>, () => void] {
  const load = useCallback(() => loadDay(date), [date]);
  const readKept = useCallback(() => keptDay(date).catch(() => null), [date]);
  const [loaded, retry] = useKeptFirst(readKept, load, watch);
  const refused = useRefused();
  const shown = useMemo((): typeof loaded => {
    if (loaded.state !== "loaded" || refused.size === 0) return loaded;
    const { value, sentBack } = loaded;
    const back = sentBack === undefined ? {} : { sentBack: notRefused(sentBack, refused) };
    return { ...loaded, value: notRefused(value, refused), ...back };
  }, [loaded, refused]);
  return [shown, retry];
}

/**
 * Once the day's list has arrived, each card it names is fetched and kept, so
 * the phone opens them in a basement: "today's and tomorrow's jobs and client
 * cards are cached" (docs/prompts/phase2-frontend.md). The cards are fetched
 * side by side, not one after another, and a card fetched in the last minute is
 * not fetched again. A locked job has no card to keep, and a
 * card that cannot be fetched or kept is let go: there is no signal, or no room.
 */
export async function keepCards(jobs: readonly JobSummary[]): Promise<void> {
  const unlocked = jobs.filter((job) => job.unlocked);
  await Promise.all(unlocked.map((job) => keepCard(job.id)));
}

async function keepCard(id: string): Promise<void> {
  const theirs = sameHands();
  // Fresh, and still on the phone: a sign-out since wipes the phone and keeps it all again.
  const fresh = Date.now() - (cardFetchedAt.get(id) ?? 0) < CARD_FRESH_MS;
  if (fresh && (await keptJob(id).catch(() => null)) !== null) return;
  const answer = await fetchCard(id);
  if (!answer.ok) return;
  const card = await withLanded(answer.body);
  if (theirs()) await keepJob(card).catch(() => undefined);
}

/**
 * One job's card. `watch` re-reads it: a write that lands changes what the job
 * has done, and the card is where the screens read that from, so the outbox's
 * own signature is passed in (apps/tech/src/lib/useOutbox.ts). A visit given back is read again too. One refused is
 * gone once no Safety sheet is over the page.
 */
export function useJob(id: string, watch: string | number = ""): readonly [KeptLoad<Job>, () => void] {
  const load = useCallback(() => loadJob(id), [id]);
  const readKept = useCallback(() => keptJob(id).catch(() => null), [id]);
  const given = useSyncExternalStore(onRefused, givenBackCount);
  const [loaded, retry] = useKeptFirst(readKept, load, `${String(watch)} ${String(given)}`);
  const isGone = useRefused().has(id) && loaded.state !== "loading";
  const shown = useMemo(() => (isGone ? failed(null, true) : loaded), [isGone, loaded]);
  return [shown, retry];
}

const NO_NAMES: ReadonlyMap<string, string> = new Map();
const NO_JOBS: ReadonlyMap<string, HeldJob> = new Map();
const NONE_TO_FIX: readonly VisitToFix[] = [];

/**
 * What a read of IndexedDB answers, read again whenever `watch` changes. A store that will not open gives nothing. Until it
 * is read again it is what it was, so each read below takes a visit refused since off what it gives.
 */
function useStored<T>(read: () => Promise<T>, nothing: T, watch: unknown): T {
  return valueOr(useAsync(read, watch)[0], nothing);
}

/**
 * The client names the phone holds, by job, from the cards `keepCards` kept:
 * what the close-out names each job by, and the rows of a day the phone kept
 * before the day's list carried names.
 */
export function useNames(watch: unknown = null): ReadonlyMap<string, string> {
  const refused = useRefused();
  const names = useStored(keptNames, NO_NAMES, watch);
  return useMemo(() => new Map([...names].filter(([id]) => !refused.has(id))), [names, refused]);
}

/** The visits with steps ops sent back, as the phone last kept them. */
export function useToFix(watch: unknown): readonly VisitToFix[] {
  const refused = useRefused();
  return notRefused(useStored(keptToFix, NONE_TO_FIX, watch), refused);
}

const noneLetGo = () => Promise.resolve(NO_JOBS);

/**
 * Each job the phone holds, locked or not, for the screens that must name a job whose card has gone; a refused one's
 * client never. What was let go of is read only where something waits of a visit the days and cards do not name, and
 * apart from them, so no name waits for it.
 */
export function useHeldJobs(waiting: ReturnType<typeof useOutbox>): ReadonlyMap<string, HeldJob> {
  // Read again beneath a Safety sheet too: what a refused visit is called by is kept a moment after its refusal is heard.
  const refused = useSyncExternalStore(onRefused, refusedNow);
  const watch = useMemo(() => [waiting, refused], [waiting, refused]);
  const held = useStored(keptJobs, NO_JOBS, watch);
  const hasUnnamed = held !== NO_JOBS && [...waiting.events, ...waiting.frames].some((each) => !held.has(each.job_id));
  const letGo = useStored(hasUnnamed ? keptLetGo : noneLetGo, NO_JOBS, watch);
  return useMemo(() => {
    const named = [...held].map(([id, job]) => [id, refused.has(id) ? { ...job, client: null } : job] as const);
    return new Map([...letGo, ...named]);
  }, [held, letGo, refused]);
}
