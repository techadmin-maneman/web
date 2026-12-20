// A client's hair profile (docs/decisions/0106-a-clients-hair-profile.md): the fit spec a piece is made to, and the
// history of what they have tried.
//
// The technician records it at a consultation, at a consultation and fit in one visit, at a first fit and at a service
// of a patch we did not supply, ops correct it in the console, and every change is a new version (src/domain/clients/hair-profiles.ts). The history is recorded with the fit
// spec, on no consent of its own: it is what the client has told us.
//
// The lists below are codes; their words are each app's. There is no CHECK on them in the database, so a new code
// needs no migration.

import type { VisitType } from "../config/visit-types.ts";
import { indiaDate } from "../lib/india-time.ts";

export const NORWOOD_STAGES = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;
export type NorwoodStage = (typeof NORWOOD_STAGES)[number];

/** The suppliers' colour codes, "#1B" written without its "#". */
export const COLOURS = ["1", "1B", "2", "3", "4", "5", "6", "7", "8"] as const;
export type Colour = (typeof COLOURS)[number];

/** In per cent, as suppliers order it: 100 and 120 in the standard range, 80 and 130 made to order, and 140. */
export const DENSITIES = [80, 100, 120, 130, 140] as const;
export type Density = (typeof DENSITIES)[number];

/** How the piece is held on: tape, glue, or both. */
export const ATTACHMENTS = ["tape", "glue", "both"] as const;
export type Attachment = (typeof ATTACHMENTS)[number];

/** The stages a client may say their own is, as the site's hair loss stages page draws them. */
export const CLIENT_STAGES = ["III", "IV", "V", "VI", "VII"] as const satisfies readonly NorwoodStage[];
export type ClientStage = (typeof CLIENT_STAGES)[number];

export const REMEDIES = ["none", "minoxidil", "finasteride", "transplant", "other_systems", "other"] as const;
export type Remedy = (typeof REMEDIES)[number];

/**
 * The base's range in inches, taken to one decimal, as suppliers order it: wide enough for any base, and narrow enough
 * that centimetres typed for inches are refused.
 */
export const MEASUREMENTS = {
  base_width_in: { min: 2, max: 12 },
  base_length_in: { min: 2, max: 14 },
} as const;
export type Measurement = keyof typeof MEASUREMENTS;

/**
 * What a profile no longer records (docs/decisions/0385-the-questions-before-a-visit.md). An old version keeps its own,
 * for the client's export, until an erasure blanks it.
 */
export const RETIRED_FIELDS = [
  "head_circumference_in",
  "front_to_nape_in",
  "ear_to_ear_in",
  "temple_to_temple_in",
  "wave",
  "hairline",
] as const;

/** Each, given as null for one release to a phone or console of the build before. */
export const RETIRED_AS_READ = {
  head_circumference_in: null,
  front_to_nape_in: null,
  ear_to_ear_in: null,
  temple_to_temple_in: null,
  wave: null,
  hairline: null,
} as const satisfies Record<(typeof RETIRED_FIELDS)[number], null>;

/** The head's measurements in centimetres, which nothing reads or writes. An erasure blanks them until they are dropped. */
export const RETIRED_CENTIMETRES = [
  "head_circumference_cm",
  "front_to_nape_cm",
  "ear_to_ear_cm",
  "temple_to_temple_cm",
] as const;

export const GREY_PERCENT = { min: 0, max: 100 } as const;

/** What a grey left blank is: none, so the profile still matches a stock code. */
export const NO_GREY = 0;

/** "Short free text". */
export const SKIN_AND_ALLERGIES_MAX = 200;

/** The earliest year a transplant is taken to have been done in. */
export const FIRST_TRANSPLANT_YEAR = 1970;

/**
 * The visits the technician records the profile at: a consultation, a consultation and fit in one visit (a declined
 * one is a consultation), a first fit, where the head is measured again before the piece goes on, and a service of a
 * patch we did not supply (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).
 */
export function takesProfile(type: VisitType, oneVisit: boolean, ownPatch = false): boolean {
  return oneVisit || ownPatch || type === "consultation" || type === "first_fit";
}

/** The visits their birth year is asked at, with the profile: a consultation, and one with the fit in the same visit. */
export const asksBirthYear = (type: VisitType | null, oneVisit: boolean): boolean =>
  oneVisit || type === "consultation";

/** Which of the questions before a visit a client is still asked. */
export interface HairQuestions {
  readonly stage: boolean;
  readonly remedies: boolean;
  /** Their skin conditions and allergies, asked with the remedies: one left empty may be none, so it is not asked alone. */
  readonly skin: boolean;
}

/** What is still to ask, given the profile as it stands; null for nothing. A client who has answered is not asked again. */
export function questionsLeft(
  latest: { readonly fit: { readonly norwood_stage: string | null }; readonly history: History | null } | null,
  answered: boolean,
): HairQuestions | null {
  if (answered) return null;
  const stage = (latest?.fit.norwood_stage ?? null) === null;
  const remedies = (latest?.history?.remedies ?? []).length === 0;
  const skin = remedies && (latest?.history?.skin_and_allergies ?? null) === null;
  return stage || remedies ? { stage, remedies, skin } : null;
}

interface History {
  readonly remedies: readonly string[];
  readonly transplant_year: number | null;
  readonly skin_and_allergies: string | null;
}

/**
 * The fields of a history that do not hold together, or none: "none" said alone and each remedy once, and
 * a transplant's year, no later than this one, given only with a transplant.
 */
export function historyProblems(history: History, now: Date): string[] {
  const problems: string[] = [];
  const named = new Set(history.remedies);
  const saysNone = named.has("none") && named.size > 1;
  if (saysNone || named.size !== history.remedies.length) problems.push("remedies");

  const year = history.transplant_year;
  if (year === null) return problems;
  const thisYear = Number(indiaDate(now).slice(0, 4));
  const inRange = year >= FIRST_TRANSPLANT_YEAR && year <= thisYear;
  if (!named.has("transplant") || !inRange) problems.push("transplant_year");
  return problems;
}
