// Today's and tomorrow's jobs and cards, kept on the phone so the app opens in
// a basement with no signal (the technician prompt's "Offline first"). Nothing
// further out is kept: a job the backend has not unlocked has no address and no
// client card to keep.
//
// Two answers of the API's are kept beside them, because no later call gives
// them back: what a check-in measured (the evidence chain's distance and its wait), and
// the instant the technician closed the job out, which the close-out's duration runs
// to. So is the job's start as the card showed it at check-in, which every
// later step is sent with. Each has a store of its own (./db.ts).

import type { CheckIn, Job, JobState, JobSummary, OutcomeRequest, VisitToFix } from "../api.ts";
import { choiceIn } from "../lib/progress.ts";
import { dayAfter } from "../lib/when.ts";
import { all, clear, put, remove, update } from "./db.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { synced } from "./last-sync.ts";
import { allKnown, keepKnown, oneKnown, refused } from "./last-known.ts";
import { isOfPatch, type KeptArrival, type KeptClosure, type KeptDay } from "./records.ts";
import { allOfTheirs, oneOfTheirs } from "./settled.ts";

export const notRefused = <V extends { readonly id: string }>(visits: readonly V[]): readonly V[] =>
  refused().size === 0 ? visits : visits.filter(({ id }) => !refused().has(id));

const keptDays = async () =>
  (await allKnown("days", (day: KeptDay) => day.date)).map((day) => ({ ...day, jobs: notRefused(day.jobs) }));
const keptCards = async () => notRefused(await allKnown("cards", (card: Job) => card.id));

export async function keepDay(date: string, jobs: readonly JobSummary[], settled = true): Promise<void> {
  await keepKnown("days", date, { date, jobs: notRefused(jobs), settled });
}

export async function keptDay(date: string): Promise<readonly JobSummary[] | null> {
  const day = await oneKnown("days", date);
  return day === null ? null : notRefused(day.jobs);
}

/** Whether a kept day's list stood when kept; a day kept before this was known, or none kept, as it did. */
export async function keptDaySettled(date: string): Promise<boolean> {
  return (await oneKnown("days", date))?.settled ?? true;
}

/**
 * Where a job stands as the API answered a write of its, kept in the day that holds it: the list then says so with no
 * signal, and before it is next read.
 */
export async function keepLanded(jobId: string, state: JobState): Promise<void> {
  // The phone's work reached us: Pending uploads says when (./last-sync.ts).
  synced(apiNow());
  const landed = (job: JobSummary) => (job.id === jobId ? { ...job, progress: state } : job);
  for (const { date, jobs } of await all("days")) {
    if (!jobs.some((job) => job.id === jobId)) continue;
    await update("days", date, (day) => (day === null ? null : { ...day, jobs: day.jobs.map(landed) }));
  }
}

/** Where a job stood when last heard of, and whether this phone checked in at it, which the day's list never says. */
export type Heard = JobState & { readonly arrived: boolean };

/** Where each job of the days the phone holds stood when last heard of, by job. */
export async function keptStates(): Promise<Map<string, Heard>> {
  const arrivals = await allOfTheirs("arrivals");
  const arrived = new Set(arrivals.filter((row) => row.arrival?.passed === true).map((row) => row.job_id));
  const states = new Map<string, Heard>();
  for (const day of await keptDays()) {
    for (const job of day.jobs) states.set(job.id, { ...job.progress, arrived: arrived.has(job.id) });
  }
  // A check-in counts before the day that holds its job is kept.
  for (const id of arrived) if (!states.has(id)) states.set(id, { started_at: null, outcome: null, arrived: true });
  return states;
}

export async function keepJob(job: Job): Promise<void> {
  if (!refused().has(job.id)) await keepKnown("cards", job.id, job);
}

export async function keptJob(id: string): Promise<Job | null> {
  const card = await oneKnown("cards", id);
  return refused().has(id) ? null : card;
}

/** How many writes have landed and visits been refused since the app opened, and how many had at each job's latest. */
let landedCount = 0;
const landedAt = new Map<string, number>();

/** How many writes have landed: noted as an answer is asked for, for `landedSince`. */
export const landings = (): number => landedCount;

/** Whether a write of the job's landed since `asked` of them had: an answer asked for then may be from before it. */
export const landedSince = (asked: number, jobId: string): boolean => (landedAt.get(jobId) ?? 0) > asked;

/** Where `code` says a visit is not theirs, its card and its row in every kept list go; what waits to be sent stays. */
export async function heedRefusal(jobId: string, code: string | null): Promise<void> {
  if (code !== "not_found") return;
  landedAt.set(jobId, ++landedCount);
  refused().add(jobId);
  await remove("cards", jobId);
  await update("device", "to_fix", (kept) =>
    kept?.key === "to_fix" && isList(kept.visits) ? { ...kept, visits: notRefused(kept.visits) } : null,
  );
  for (const { date } of await all("days")) {
    await update("days", date, (day) => day && { ...day, jobs: notRefused(day.jobs) });
  }
}

/**
 * What a landed write leaves on the day and card the phone keeps: where the job stands, a one visit's choice from its
 * piece step, and the approval its ask was answered with (ADR 0358), kept on its card before the write leaves the
 * outbox, so nothing before the card is read again reads the choice as unmade or the ask as unsent.
 */
export async function keepWhatLanded(
  event: { readonly job_id: string; readonly kind: string; readonly body: unknown },
  state: JobState | null,
  answer: unknown = null,
): Promise<void> {
  landedCount += 1;
  landedAt.set(event.job_id, landedCount);
  if (state !== null) await keepLanded(event.job_id, state);
  const choice = event.kind === "piece" ? choiceIn(event.body) : null;
  const asked = event.kind === "fit_approval" ? (answer as Job["fit_approval"]) : null;
  if (choice === null && asked === null) return;
  await update("cards", event.job_id, (card) =>
    card?.one_visit === true
      ? { ...card, client_choice: choice ?? card.client_choice, fit_approval: asked ?? card.fit_approval }
      : null,
  );
}

/** One part of a no-show's evidence, kept beside the others of its job. */
async function keepAtTheDoor(jobId: string, part: Partial<KeptArrival>): Promise<void> {
  await update("arrivals", jobId, (kept) => ({ ...(kept ?? { job_id: jobId }), ...part }));
}

/** What the check-in measured: the distance, the radius, and when the no-show wait ends. */
export async function keepArrival(jobId: string, arrival: CheckIn): Promise<void> {
  await keepAtTheDoor(jobId, { arrival });
}

export async function keptArrival(jobId: string): Promise<CheckIn | null> {
  return (await oneOfTheirs("arrivals", jobId))?.arrival ?? null;
}

/** That the technician called the client from the door: part of a no-show's evidence, kept with the check-in's. */
export async function keepCalled(jobId: string, at: number = apiNow()): Promise<void> {
  await keepAtTheDoor(jobId, { called_at: at });
}

export async function keptCalled(jobId: string): Promise<number | null> {
  return (await oneOfTheirs("arrivals", jobId))?.called_at ?? null;
}

/** When the door's photograph was taken, kept with the call's, for the no-show's close to say. */
export async function keepPhotographed(jobId: string, at: number = apiNow()): Promise<void> {
  await keepAtTheDoor(jobId, { photographed_at: at });
}

export async function keptPhotographed(jobId: string): Promise<number | null> {
  return (await oneOfTheirs("arrivals", jobId))?.photographed_at ?? null;
}

/** When the technician took the outcome, which the close-out's duration runs to, and what was chosen, which it repeats. */
export async function keepClosed(
  jobId: string,
  at: number = apiNow(),
  outcome: OutcomeRequest | null = null,
): Promise<void> {
  await put("closures", { job_id: jobId, at, outcome });
}

export const keptClosure = (jobId: string): Promise<KeptClosure | null> => oneOfTheirs("closures", jobId);

export async function keptClosed(jobId: string): Promise<number | null> {
  return (await keptClosure(jobId))?.at ?? null;
}

export async function keptOutcome(jobId: string): Promise<OutcomeRequest | null> {
  return (await keptClosure(jobId))?.outcome ?? null;
}

/**
 * The job's start as the card showed it when the technician checked in. Every later step is sent with it, so a move
 * made after they arrived is refused, not taken in by a card read again since.
 */
export async function keepStartAtCheckIn(jobId: string, startsAt: string): Promise<void> {
  await put("starts", { job_id: jobId, starts_at: startsAt });
}

export async function keptStartAtCheckIn(jobId: string): Promise<string | null> {
  return (await oneOfTheirs("starts", jobId))?.starts_at ?? null;
}

/** Once the technician lets go of a job's work: a check-in on it again keeps the start the card then has. */
export async function forgetStartAtCheckIn(jobId: string): Promise<void> {
  await remove("starts", jobId);
}

/** A close the technician went on without: when it was made and what was chosen go with it. */
export const forgetClosed = (jobId: string): Promise<void> => remove("closures", jobId);

/** A job whose unsent work the technician let go of: its arrival and close-out go too, so only what landed speaks. */
export async function forgetMarks(jobId: string): Promise<void> {
  await remove("arrivals", jobId);
  await forgetClosed(jobId);
}

/** Each job whose card the phone holds, by its client's name: what the close-out reads. */
export async function keptNames(): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const card of await keptCards()) if (card.client !== null) names.set(card.id, card.client.name);
  return names;
}

/** What the phone holds of a job whether or not its card is open: when, what and where, and the client once open. */
export interface HeldJob {
  readonly starts_at: string;
  readonly type: JobSummary["type"];
  readonly one_visit: boolean;
  readonly sector: string | null;
  readonly client: string | null;
}

type Listed = Pick<JobSummary, "starts_at" | "type" | "one_visit" | "sector">;

const heldOf = (job: Listed, client: string | null): HeldJob => ({
  starts_at: job.starts_at,
  type: job.type,
  one_visit: job.one_visit,
  sector: job.sector,
  client,
});

/**
 * Each job the phone holds, from its card, else from the day's list it is on. A card read again after ops moved the
 * job carries its new start (apps/tech/src/store/outbox.ts).
 */
export async function keptJobs(): Promise<Map<string, HeldJob>> {
  const jobs = new Map<string, HeldJob>();
  for (const day of await keptDays()) for (const job of day.jobs) jobs.set(job.id, heldOf(job, null));
  for (const card of await keptCards()) jobs.set(card.id, heldOf(card, card.client?.name ?? null));
  return jobs;
}

/** The days and the clients' cards, gone; each job's arrival and close-out stay with the work not yet sent. */
export async function dropCards(): Promise<void> {
  await clear("days");
  await clear("cards");
  await remove("device", "to_fix");
}

/** The visits with steps ops sent back, as the day's list said them, kept for Today with no signal. */
export async function keepToFix(visits: readonly VisitToFix[]): Promise<void> {
  await put("device", { key: "to_fix", visits: notRefused(visits) });
}

/** Whether a kept list is one: a broken answer can leave anything. */
const isList = (value: unknown): value is readonly VisitToFix[] => Array.isArray(value);

export async function keptToFix(): Promise<readonly VisitToFix[]> {
  const kept = await oneOfTheirs("device", "to_fix");
  // A list a broken answer left unreadable reads as none, until the day is read again.
  return kept?.key === "to_fix" && isList(kept.visits) ? notRefused(kept.visits) : [];
}

/** Everything the phone holds of the jobs, gone. */
export async function dropJobs(): Promise<void> {
  await dropCards();
  for (const name of ["arrivals", "closures", "starts"] as const) await clear(name);
}

/**
 * Lets go of everything but today's and tomorrow's jobs, and any job whose
 * work has not reached us yet. Run each time a day arrives fresh from the API
 * (apps/tech/src/lib/useDay.ts), so a client's card stays on the phone while
 * the job is in those two days, and no longer.
 */
export async function forgetOld(today: string, unsent: ReadonlySet<string>): Promise<void> {
  const days = new Set([today, dayAfter(today)]);
  const jobs = new Set(unsent);
  for (const day of await all("days")) {
    if (days.has(day.date)) for (const job of day.jobs) jobs.add(job.id);
    else await remove("days", day.date);
  }
  for (const card of await all("cards")) if (!jobs.has(card.id)) await remove("cards", card.id);
  for (const name of ["arrivals", "closures", "starts"] as const) {
    for (const mark of await all(name)) if (!jobs.has(mark.job_id)) await remove(name, mark.job_id);
  }
  // A photograph of a patch, taken and its sheet put away, keeps no card (./outbox.ts, unsentJobs), and goes with it.
  for (const frame of await all("frames")) {
    if (isOfPatch(frame) && !jobs.has(frame.job_id)) await remove("frames", frame.id);
  }
}
