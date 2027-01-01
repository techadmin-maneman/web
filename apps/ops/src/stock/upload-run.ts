// Recording the movements of a file (./UploadMovements.tsx), a few rows a request, in order. A row refused as it is
// written stops the rest, and what landed before it stays. Where a request's answer never came, the file goes on from
// that request: the same rows go under the same key, so none is recorded twice.

import type { Failure } from "@maneman/web-kit/refusal";
import type { Stock } from "../api.ts";
import { stock as copy } from "../content/stock.ts";
import type { FileRow, MovementLine, MovementsRead } from "./movements-file.ts";
import { stockApi } from "./stock-api.ts";

const words = copy.upload;

/** Rows a request: well inside a request's budget of queries, however the rows mix. */
const ROWS_A_REQUEST = 25;

/** A request refused for these wrote nothing: its checks come before any row is written. */
const REFUSED_WHOLE: ReadonlySet<string> = new Set(["invalid_request", "not_found", "not_permitted"]);

/** How long the same rows may go again: the API forgets a request's key a day after it went (src/http/idempotency.ts). */
const GOES_ON_FOR_MS = 23 * 60 * 60 * 1000;

/** A file whose answer was lost, in the drawer it was sent from: its rows, and the request it goes on from. */
export interface Paused {
  readonly rows: readonly FileRow[];
  /** How many of its rows are recorded for sure. */
  readonly from: number;
  /** When the request that was lost first went. */
  readonly sentAt: number;
}

/** What is still not known of a file once its drawer has closed. */
export interface Unsure {
  /** What to do about it, naming its rows. */
  readonly said: string;
  /** The rows recorded, or those of the request that was lost where none is for sure. */
  readonly begins: readonly MovementLine[];
}

/** How a press went, its stock as the last answer gave it. */
type Outcome = { readonly after: Stock | null } & (
  | { readonly kind: "done" }
  | { readonly kind: "refused"; readonly said: string | null; readonly failure: Failure | null }
  | { readonly kind: "lost"; readonly failure: Failure; readonly paused: Paused; readonly unsure: Unsure }
);

/** Why a row was refused as it was written, from the field the server names; null where it is none of these. */
function whyOf(fields: readonly string[]): string | null {
  const [field] = fields;
  if (field === "quantity.held") return words.whys.held;
  if (field === "consumable_code") return words.whys.item;
  if (field === "place_id" || field === "from") return words.whys.place;
  if (field === "to") return words.whys.to;
  return null;
}

const movementsOf = (rows: readonly FileRow[]): MovementLine[] => rows.map(({ movement }) => movement);

/** The rows recorded a request at a time, in order, until one is refused, an answer is lost, or every one has landed. */
export async function recordRows(rows: readonly FileRow[], paused: Paused | null, now: () => number): Promise<Outcome> {
  let after: Stock | null = null;
  for (let from = paused?.from ?? 0; from < rows.length; from += ROWS_A_REQUEST) {
    const sent = rows.slice(from, from + ROWS_A_REQUEST);
    const sentAt = from === paused?.from ? paused.sentAt : now();
    const answer = await stockApi.recordMovements(movementsOf(sent));
    const sure = rows[from - 1]?.line ?? null;
    if (!answer.ok) {
      const failure = { code: answer.code, fields: answer.fields };
      if (REFUSED_WHOLE.has(answer.code))
        return { kind: "refused", after, said: sure === null ? null : words.partly(sure), failure };
      const said = words.unsure(sure, sent.at(-1)?.line ?? 0);
      const begins = movementsOf(from === 0 ? sent : rows.slice(0, from));
      return { kind: "lost", after, failure, paused: { rows, from, sentAt }, unsure: { said, begins } };
    }
    const { recorded, refused, ...stock } = answer.body;
    // Recorded but not read again: the page reads for itself after any write.
    after = "consumables" in stock ? stock : null;
    if (refused === null) continue;
    const said = words.stopped(from + recorded, sent[refused.index]?.line ?? 0, whyOf(refused.fields));
    return { kind: "refused", after, said, failure: null };
  }
  return { kind: "done", after };
}

/** Whether a file's rows begin with these movements, each in its place. */
const isBegunBy = (rows: readonly (FileRow | null)[], movements: readonly MovementLine[]): boolean =>
  movements.every((each, at) => JSON.stringify(rows[at]?.movement) === JSON.stringify(each));

/** The rows of a file chosen again that go on from where it was lost, as this reading numbers them; null for another file. */
export function goesOn(read: MovementsRead | null, paused: Paused | null): readonly FileRow[] | null {
  if (read?.ok !== true || paused === null) return null;
  const rows = read.comesTo.filter((row) => row !== null);
  const isWhole = read.comesTo.length === paused.rows.length && rows.length === read.comesTo.length;
  return isWhole && isBegunBy(rows, movementsOf(paused.rows)) ? rows : null;
}

/** Whether the API may have forgotten the request that was lost, so the same rows would be recorded again. */
export const isForgotten = (paused: Paused, now: number): boolean => now - paused.sentAt >= GOES_ON_FOR_MS;

/**
 * What is said of the file whose answer was lost, beside the one chosen now: all of it where none is chosen or this one
 * begins as that did, and what to do alone where a row may be refused for one that landed.
 */
export function unsureOf(unsure: Unsure | null, read: MovementsRead | null): string | null {
  if (unsure === null || read === null) return unsure?.said ?? null;
  if (!read.ok) return null;
  if (isBegunBy(read.comesTo, unsure.begins)) return unsure.said;
  return read.refused.some(({ why }) => why === "held") ? words.look : null;
}
