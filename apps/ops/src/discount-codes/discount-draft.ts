// A discount code as ops are making it (./DiscountCodeForm.tsx): every box holds text until it is sent, and rupees
// become paise only then; and its summary, which says what will be made before anything is.

import { paiseFromRupees, rupees, rupeesTyped } from "@maneman/web-kit/money";
import { plainDay } from "@maneman/web-kit/plain-date";
import { isCodeText } from "@rules/policy/discount-codes.ts";
import type { DiscountCode, DiscountCodesNew } from "../api.ts";
import { settings } from "../content/settings.ts";

const copy = settings.discountCodes;

type Kind = DiscountCodesNew["kind"];
export type Covered = DiscountCodesNew["covers"][number];

/** What a code may cover, in the order the form offers them. */
export const COVERS: readonly Covered[] = ["first_fit", "service", "replacement"];

export interface Draft {
  readonly how: "typed" | "generated";
  readonly code: string;
  readonly count: string;
  readonly kind: Kind;
  /** Per cent for a percentage; rupees for an amount. */
  readonly value: string;
  /** Rupees. */
  readonly cap: string;
  readonly covers: readonly Covered[];
  readonly expiresOn: string;
  readonly maxUses: string;
  readonly oncePerClient: boolean;
}

export const EMPTY: Draft = {
  how: "typed",
  code: "",
  count: "1",
  kind: "percent",
  value: "",
  cap: "",
  covers: [],
  expiresOn: "",
  maxUses: "",
  oncePerClient: true,
};

/** A box left empty is a limit left out. */
const optional = (text: string): string | null => (text.trim() === "" ? null : text.trim());

/** The limits that can be left out, whose box says so where what it holds is no figure. */
export type Limit = "cap" | "max_uses";
/** Whole and at least one, as the server takes both: no paise in a cap, and a code nobody could use is none. */
const isLimit = (typed: string): boolean => /^(0*[1-9]\d*)?$/.test(typed.trim());

/** The limits typed as no whole number, which would be sent as none, a code with no limit at all, or come back refused. */
export function unreadLimits(draft: Draft): readonly Limit[] {
  const isCapRead = draft.kind !== "percent" || isLimit(draft.cap);
  const isUsesRead = isBatch(draft) || isLimit(draft.maxUses);
  return [...(isCapRead ? [] : ["cap" as const]), ...(isUsesRead ? [] : ["max_uses" as const])];
}

/** More than one generated: a batch, each code single-use. */
export const isBatch = (draft: Draft): boolean => draft.how === "generated" && Number(draft.count) > 1;

/** How many bookings each code may be on: one each for a batch, else what was typed, if anything. */
function usesOf(draft: Draft): { max_uses?: number } {
  if (isBatch(draft)) return { max_uses: 1 };
  const typed = optional(draft.maxUses);
  return typed === null ? {} : { max_uses: Number(typed) };
}

/** A code's terms, as a change to them sends them: what a code made sends, but its text and how many. */
export type DiscountCodeTerms = Omit<DiscountCodesNew, "code" | "count">;

/** A code made, in the form's boxes, to change its terms: rupees back from paise. */
export function draftOf(code: DiscountCode): Draft {
  return {
    how: "typed",
    code: code.code,
    count: "1",
    kind: code.kind,
    value: code.kind === "percent" ? String(code.value) : rupeesTyped(code.value),
    cap: code.cap === null ? "" : rupeesTyped(code.cap),
    covers: code.covers,
    expiresOn: code.expires_on ?? "",
    maxUses: code.max_uses === null ? "" : String(code.max_uses),
    oncePerClient: code.once_per_client,
  };
}

/** What a change to a code's terms sends: the form's terms, its text left as it was made. */
export function termsOf(draft: Draft): DiscountCodeTerms {
  const { kind, value, cap, covers, expires_on, max_uses, once_per_client } = requestOf({ ...draft, how: "typed" });
  return {
    kind,
    value,
    ...(cap === undefined ? {} : { cap }),
    covers,
    ...(expires_on === undefined ? {} : { expires_on }),
    ...(max_uses === undefined ? {} : { max_uses }),
    once_per_client,
  };
}

/** What the form sends: numbers and paise from its text. */
export function requestOf(draft: Draft): DiscountCodesNew {
  const cap = optional(draft.cap);
  const expiresOn = optional(draft.expiresOn);
  return {
    ...(draft.how === "typed" ? { code: draft.code.trim() } : { count: Number(draft.count) }),
    kind: draft.kind,
    value: draft.kind === "percent" ? Number(draft.value) : paiseFromRupees(draft.value),
    ...(draft.kind === "percent" && cap !== null ? { cap: paiseFromRupees(cap) } : {}),
    covers: [...draft.covers],
    ...(expiresOn === null ? {} : { expires_on: expiresOn }),
    ...usesOf(draft),
    once_per_client: draft.oncePerClient,
  };
}

/** A typed code that cannot be one, said beside its box before anything is checked; null while it can. */
export const codeError = (draft: Draft): string | null =>
  draft.how === "typed" && draft.code.trim() !== "" && !isCodeText(draft.code) ? copy.errors.code : null;

/** Whether every box the code needs is filled in: the rest the API checks, and names the box it refuses. */
export function isReady(draft: Draft): boolean {
  const named = draft.how === "typed" ? draft.code.trim() !== "" : draft.count.trim() !== "";
  if (unreadLimits(draft).length > 0) return false;
  return named && codeError(draft) === null && draft.value.trim() !== "" && draft.covers.length > 0;
}

/** The summary's first line: the code typed, or how many are generated. */
function madeLine(draft: Draft): string {
  if (draft.how === "typed") return copy.oneTyped(draft.code.trim().toUpperCase());
  return isBatch(draft) ? copy.manyGenerated(Number(draft.count)) : copy.oneGenerated;
}

/** What each code takes off, as the summary says it: "10%, at most Rs. 1,234", or "Rs. 100". */
function offWords(sent: DiscountCodesNew): string {
  if (sent.kind === "amount") return rupees(sent.value);
  const cap = sent.cap ?? null;
  return copy.percentOff(sent.value, cap === null ? null : rupees(cap));
}

/** The summary's lines: what is made, what each takes off, on what, until when, and how often. */
export function checkLines(draft: Draft, sent: DiscountCodesNew): string[] {
  const covered = sent.covers.map((kind) => copy.coverNames[kind]).join("; ");
  const lastDay = sent.expires_on ?? null;
  return [
    madeLine(draft),
    copy.off(offWords(sent)),
    copy.covering(covered),
    copy.until(lastDay === null ? null : plainDay(lastDay)),
    copy.usesLine(sent.max_uses ?? null, sent.once_per_client),
  ];
}
