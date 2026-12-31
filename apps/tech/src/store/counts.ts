// What was counted at each visit's consumables step, kept beside the outbox so the step opens on the true counts
// however often it is opened. The kit moves by the difference between one landing and the next, so counts sent twice
// must be the last ones given. When newer counts may join the outbox is ./deliver-counts.ts.

import { apiNow } from "@maneman/web-kit/clock";
import type { EventBody } from "../api.ts";
import { get, update } from "./db.ts";
import type { CountsGiven, DeviceRecord, VisitCounts } from "./records.ts";
import type { Queued } from "./replay.ts";
import { oneOfTheirs, stillFor } from "./settled.ts";

export type Counts = EventBody<"consumables">;

/** How long landed counts are kept: ops may send a step back weeks after its visit. */
const KEPT_FOR_MS = 30 * 24 * 60 * 60 * 1000;

type Visits = Readonly<Record<string, VisitCounts>>;

const visitsIn = (kept: DeviceRecord | null): Visits => (kept?.key === "counts" ? kept.visits : {});

export const keptCounts = async (): Promise<Visits> => visitsIn(await oneOfTheirs("device", "counts"));

/** What a step sent, by code. */
export const byCode = (counts: Counts | null): ReadonlyMap<string, number> =>
  new Map((counts?.items ?? []).flatMap((item) => ("code" in item ? [[item.code, item.quantity]] : [])));

/** A body's counts and reason, written one way whatever order its items were added in. */
function inOneOrder(body: unknown): string {
  const { items, short_reason: reason } = (body ?? {}) as Partial<Counts>;
  const lines = (Array.isArray(items) ? items : []).map((item) =>
    JSON.stringify(["code" in item ? item.code : item.name, item.quantity]),
  );
  return JSON.stringify([lines.sort(), reason ?? null]);
}

export const sameCounts = (one: unknown, other: unknown): boolean => inOneOrder(one) === inOneOrder(other);

/** One visit's record changed by what it was, in one transaction; `to` answers null to leave it. */
async function change(
  jobId: string,
  theirs: () => boolean,
  to: (was: VisitCounts) => VisitCounts | null,
): Promise<void> {
  await update("device", "counts", (kept) => {
    const visits = visitsIn(kept);
    const next = theirs() ? to(visits[jobId] ?? {}) : null;
    return next === null ? null : { key: "counts", visits: { ...visits, [jobId]: next } };
  });
}

/**
 * Keeps the last counts given, in the place of any before them, until the outbox has them. Where the visit expects
 * more than it did, the same counts and reason now answer for more, so they are to be sent again.
 */
export async function keepGiven(jobId: string, given: CountsGiven, theirs: () => boolean): Promise<void> {
  stillFor(theirs);
  await change(jobId, theirs, (was) => {
    const isMore = given.expected.some((code) => was.expected?.includes(code) === false);
    const sent = was.sent !== undefined && isMore ? { sent: { ...was.sent, unsure: true as const } } : {};
    return { ...was, ...sent, given, expected: given.expected };
  });
  stillFor(theirs);
}

/** Lets go of counts the outbox has, or that landed: only those, where others were given meanwhile. */
export async function dropGiven(jobId: string, { press }: CountsGiven, theirs: () => boolean): Promise<void> {
  await change(jobId, theirs, ({ given, ...rest }) => (given?.press === press ? rest : null));
}

/**
 * Keeps the counts that landed. An older step's never take a newer one's place, and a step answered a second time
 * leaves what its first answer kept.
 */
export async function keepSent(
  { job_id: jobId, seq, body }: { readonly job_id: string; readonly seq: number; readonly body: unknown },
  isReplay: boolean,
  theirs: () => boolean,
): Promise<void> {
  await change(jobId, theirs, (was) => {
    const { sent } = was;
    if ((sent?.seq ?? 0) > seq) return null;
    const isKept = sent?.seq === seq && sent.unsure !== true && sameCounts(sent.body, body);
    if (isReplay && isKept) return null;
    return { ...was, sent: { body: body as Counts, at: apiNow(), seq, ...(isReplay ? { replayed: true } : {}) } };
  });
}

/** Whether the API refused a step for an item it does not know, as one ops deleted; it does not say which. */
export const isItemRefused = (step: Queued): boolean => step.state === "refused" && step.fields.includes("items");

/**
 * The visit's unsent work is about to be deleted: counts given go with it. Where a step goes too, the API may or may
 * not have it, so the last counts are kept as unsure, and the next press sends them whatever they are.
 */
export async function keepDeleted(jobId: string, step: Queued | undefined, theirs: () => boolean): Promise<void> {
  stillFor(theirs);
  await change(jobId, theirs, ({ given, ...rest }) => {
    if (step === undefined) return given === undefined ? null : rest;
    const body = given?.body ?? (step.body as Counts);
    const refused = isItemRefused(step) ? { refused: true as const } : {};
    return { ...rest, sent: { body, at: apiNow(), seq: step.seq, unsure: true, ...refused } };
  });
  stillFor(theirs);
}

/** Whether ops sent the step back since it last landed. A replayed answer was recorded before, at a time not known. */
export function isAskedAgain({ given, sent }: VisitCounts): boolean {
  const again = given?.again ?? null;
  if (again === null) return false;
  return sent === undefined || sent.replayed === true || sent.at <= Date.parse(again);
}

/** Whether the counts given are what the API has, so sending them would say nothing new. */
export const isAsSent = (visit: VisitCounts): boolean =>
  visit.sent !== undefined &&
  visit.sent.unsure !== true &&
  !isAskedAgain(visit) &&
  sameCounts(visit.sent.body, visit.given?.body);

/** Lets go of counts landed over thirty days ago, but for a visit ops sent back. Counts not yet sent never go by age. */
export async function forgetOldCounts(toFix: ReadonlySet<string>): Promise<void> {
  if ((await get("device", "counts")) === null) return;
  const oldest = apiNow() - KEPT_FOR_MS;
  await update("device", "counts", (kept) => {
    const visits = Object.entries(visitsIn(kept));
    const staying = visits.filter(
      ([id, { given, sent }]) => given !== undefined || (sent !== undefined && (sent.at > oldest || toFix.has(id))),
    );
    return staying.length === visits.length ? null : { key: "counts", visits: Object.fromEntries(staying) };
  });
}
