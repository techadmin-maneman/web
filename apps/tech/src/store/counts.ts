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

type Landed = Pick<Queued, "job_id" | "seq"> & { readonly body: unknown };

/** Keeps the counts that landed: an older step's never in a newer one's place, nor a second answer in its first's. */
export async function keepSent(step: Landed, isReplay: boolean, theirs: () => boolean): Promise<void> {
  const { seq, body } = step;
  await change(step.job_id, theirs, (was) => {
    const { sent } = was;
    const known = [...new Set([...(was.known ?? []), ...byCode(body as Counts).keys()])];
    if ((sent?.seq ?? 0) > seq) return { ...was, known };
    const isKept = sent?.seq === seq && sent.unsure !== true && sameCounts(sent.body, body);
    if (isReplay && isKept) return null;
    const replayed = isReplay ? { replayed: true as const } : {};
    return { ...was, known, sent: { body: body as Counts, at: apiNow(), seq, ...replayed } };
  });
}

/**
 * The codes the API may not know once it has refused a step for its items, as ops deleted them: those it names, as
 * "items.glue"; from an API that names none, every one of the last counts that never landed.
 */
export function doubtedIn(step: Queued, last: Counts, known: readonly string[] = []): readonly string[] {
  if (step.state !== "refused" || !step.fields.includes("items")) return [];
  const named = step.fields.filter((field) => field.startsWith("items.")).map((field) => field.slice("items.".length));
  return named.length > 0 ? named : [...byCode(last).keys()].filter((code) => !known.includes(code));
}

/**
 * The step on the card as it reads now: the codes with a row, each one's count, and what Next sends. What was typed, or
 * sent before, goes though its item has left the card, or the kit would be given it back; but for one in doubt.
 */
export function countsOn(
  offered: readonly { readonly code: string; readonly expected: number }[],
  { last, doubted }: { readonly last: Counts | null; readonly doubted: readonly string[] },
  typed: ReadonlyMap<string, number>,
) {
  const opensAt = last === null ? new Map(offered.map((each) => [each.code, each.expected])) : byCode(last);
  const countOf = (code: string) => typed.get(code) ?? opensAt.get(code) ?? 0;
  const standing = offered.filter((each) => each.expected > 0 || opensAt.get(each.code)).map((each) => each.code);
  const shown = [...new Set([...standing, ...typed.keys()])];
  const isGone = (code: string) => doubted.includes(code) && !offered.some((each) => each.code === code);
  const unlisted = (last?.items ?? []).filter((item) => !("code" in item && shown.includes(item.code)));
  const lines = [...shown.map((code) => ({ code, quantity: countOf(code) })), ...unlisted];
  const items = lines.filter((item) => item.quantity > 0 && !("code" in item && isGone(item.code)));
  return { shown, countOf, items };
}

/**
 * The visit's unsent work is about to be deleted: counts given go with it. Where a step goes too, the API may or may
 * not have it, so the last counts are kept as unsure, and the next press sends them whatever they are.
 */
export async function keepDeleted(jobId: string, step: Queued | undefined, theirs: () => boolean): Promise<void> {
  stillFor(theirs);
  await change(jobId, theirs, ({ given, ...rest }) => {
    if (step === undefined) return given === undefined ? null : rest;
    const body = given?.body ?? (step.body as Counts);
    const doubted = doubtedIn(step, body, rest.known);
    return { ...rest, sent: { body, at: apiNow(), seq: step.seq, unsure: true, doubted } };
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
