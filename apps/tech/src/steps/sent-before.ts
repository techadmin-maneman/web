// What a refused step sent, read back so the screen putting it right starts from it rather than blank. The outbox
// keeps a step's body as it was queued, with no type, so each part is checked before it is used.

import { isOneOf } from "@rules/lib/one-of.ts";
import { PATCH_KINDS } from "@rules/config/patch-kinds.ts";
import type { ChecklistRequest, Job, OutcomeRequest, PieceDeclined, PieceFitted } from "../api.ts";
import type { Queued } from "../store/outbox.ts";

/** A request's fields by name, each still to be checked. */
type Unchecked<T> = { readonly [K in keyof T]?: unknown };

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields | null =>
  typeof value === "object" && value !== null ? (value as Fields) : null;

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

/** The checklist items the refused step ticked, of those the card still lists. */
export function checklistSent(refused: Queued | null, listed: readonly string[]): string[] {
  const sent: Unchecked<ChecklistRequest> | null = fieldsOf(refused?.body);
  const done = sent?.done;
  if (!Array.isArray(done)) return [];
  return done.filter((item): item is string => typeof item === "string" && listed.includes(item));
}

export interface PieceSent {
  readonly declined: boolean;
  /** A one visit's product, by its tier; null where none was sent. */
  readonly product: string | null;
  /** A one visit's product with its fit booked for another day. */
  readonly later: boolean;
  readonly code: string;
  /** The piece had no label to read (docs/decisions/0291-pieces-without-labels.md). */
  readonly noLabel: boolean;
  readonly base: string;
  readonly lot: string;
  /** The hair system from the kit, by its stock code; null where none was sent. */
  readonly stock: string | null;
  /** On a replacement, why the piece that came off failed, as sent; null where it was not said. */
  readonly failure: string | null;
}

/** Why the piece that came off failed, as a step sent it; null for none. */
function failureSent(oldPiece: unknown): string | null {
  const reason = fieldsOf(oldPiece)?.failure_reason;
  return typeof reason === "string" ? reason : null;
}

/** The piece the refused step sent, or null where there is no refused step. */
export function pieceSent(refused: Queued | null): PieceSent | null {
  const sent: Unchecked<PieceFitted & PieceDeclined & { fit_later: true }> | null = fieldsOf(refused?.body);
  if (sent === null) return null;
  return {
    declined: sent.declined === true,
    product: typeof sent.product === "string" ? sent.product : null,
    later: sent.fit_later === true,
    code: textOf(sent.piece_code),
    noLabel: sent.no_label === true,
    base: textOf(sent.base),
    lot: textOf(sent.supplier_lot),
    stock: typeof sent.stock_code === "string" ? sent.stock_code : null,
    failure: failureSent(sent.old_piece),
  };
}

type PartialOutcome = Extract<OutcomeRequest, { outcome: "partial" }>;

interface OutcomeSent {
  readonly choice: OutcomeRequest["outcome"];
  /** A partial's reason, when the card still offers it. */
  readonly reason: string | null;
  /** The note for the next technician and the alert, as written; empty where none was. */
  readonly note: string;
  readonly alert: string;
  /** The patch they wear, as it was picked; null where none was. */
  readonly patch: Job["current_patch"];
}

/** The patch a refused close sent; null for one that sent none, or not as this build knows them. */
function patchSent(sent: unknown): Job["current_patch"] {
  const { brand, kind, fitted_month, last_service_date } = fieldsOf(sent) ?? {};
  if (!isOneOf(PATCH_KINDS, kind)) return null;
  const said = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    ...{ kind, brand: said(brand) },
    ...{ fitted_month: said(fitted_month), last_service_date: said(last_service_date) },
  };
}

/** The outcome the refused step sent, or null where there is none to start from. */
export function outcomeSent(refused: Queued | null, offered: readonly string[]): OutcomeSent | null {
  const sent: Unchecked<PartialOutcome> | null = fieldsOf(refused?.body);
  if (sent?.outcome !== "done" && sent?.outcome !== "partial") return null;
  const notes = {
    note: textOf(sent.handoff_note),
    alert: textOf(sent.client_alert),
    patch: patchSent(sent.current_patch),
  };
  if (sent.outcome === "done") return { choice: "done", reason: null, ...notes };
  const reason = typeof sent.reason === "string" && offered.includes(sent.reason) ? sent.reason : null;
  return { choice: "partial", reason, ...notes };
}
