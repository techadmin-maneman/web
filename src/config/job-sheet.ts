// The job sheet a technician fills in, step by step (src/policy/in-job-steps.ts):
// the committed lists, which stand until ops set their own.
//
// Ops set the job sheet in the console (docs/decisions/0087-consumables-and-stock.md), so the lists here are what a
// kind of visit takes until ops save its checklist, and what the reasons are until ops save theirs
// (src/domain/field/job-sheet-settings.ts). Every label the design does not draw is a placeholder (open point 28).
//
// Consumables are not here: ops keep their catalogue, and what each service is
// expected to use, in the console (src/domain/inventory/expected-use.ts).

import type { VisitType } from "./visit-types.ts";

/** One item of a list: the code the app sends back, and the words the technician reads. */
export interface JobSheetItem {
  readonly id: string;
  readonly label: string;
  /** A checklist item's words on the client's record, under "What was done"; null for one only the technician needs. */
  readonly client?: string | null;
}

/**
 * The checklist per visit type; ops change them in Settings, Job sheet. The ids are what a visit records, and never
 * change.
 */
export const CHECKLIST: Readonly<Record<VisitType, readonly JobSheetItem[]>> = {
  consultation: [
    { id: "scalp_checked", label: "Scalp and hairline checked", client: "Scalp and hairline checked" },
    { id: "measurements_taken", label: "Measurements taken", client: "Measurements taken" },
    { id: "options_shown", label: "Options and prices shown", client: "Options and prices talked through" },
  ],
  first_fit: [
    { id: "template_checked", label: "Template checked against the head", client: null },
    { id: "base_trimmed", label: "Base trimmed and shaped", client: "Base trimmed and shaped" },
    { id: "adhesive_applied", label: "Adhesive applied", client: "Adhesive applied" },
    { id: "piece_set", label: "Hair system set and pressed", client: "Hair system set and pressed" },
    { id: "cut_and_styled", label: "Cut and styled", client: "Cut and styled" },
    { id: "aftercare_explained", label: "Aftercare explained", client: "Aftercare explained" },
  ],
  service: [
    { id: "piece_removed", label: "Hair system removed", client: "Hair system removed" },
    { id: "scalp_cleaned", label: "Scalp cleaned", client: "Scalp cleaned" },
    { id: "piece_cleaned", label: "Hair system cleaned", client: "Hair system cleaned" },
    { id: "adhesive_renewed", label: "Adhesive renewed", client: "Adhesive renewed" },
    { id: "piece_refitted", label: "Hair system refitted", client: "Refitted" },
    { id: "cut_and_styled", label: "Cut and styled", client: "Cut and styled" },
  ],
  replacement: [
    { id: "old_piece_removed", label: "Old hair system removed", client: "Old hair system removed" },
    { id: "scalp_cleaned", label: "Scalp cleaned", client: "Scalp cleaned" },
    { id: "new_piece_checked", label: "New hair system checked against its label", client: null },
    { id: "adhesive_applied", label: "Adhesive applied", client: "Adhesive applied" },
    { id: "piece_set", label: "Hair system set and pressed", client: "New hair system set and pressed" },
    { id: "cut_and_styled", label: "Cut and styled", client: "Cut and styled" },
  ],
};

/**
 * The reasons behind "Partial · pick a reason", the clinical two among them.
 * "Ops needs the full set — these drive the task queue", which is why a reason
 * is checked against the list in force before any write.
 */
export const PARTIAL_REASONS: readonly JobSheetItem[] = [
  { id: "client_stopped_it", label: "Client stopped it partway" },
  { id: "piece_not_ready", label: "Hair system not ready" },
  { id: "client_unwell", label: "Client unwell" },
  { id: "more_time_needed", label: "More time needed" },
  // The commonest clinical stops, which a technician must be able to give.
  { id: "scalp_not_suitable", label: "Scalp not suitable today" },
  { id: "skin_reaction", label: "Skin reaction or allergy" },
];

/**
 * Why a client is not going ahead with a fit after their consultation, picked in the technician app at the
 * consultation's close or in the console as its First fit to book task closes (docs/decisions/0149-lost-reasons.md).
 * Ops keep the list; these stand until they save their own.
 */
export const LOST_REASONS: readonly JobSheetItem[] = [
  { id: "price", label: "The price" },
  { id: "not_ready", label: "Not ready yet" },
  { id: "thinking_it_over", label: "Thinking it over" },
  { id: "chose_another_option", label: "Chose another option" },
  { id: "not_suited", label: "Not suited to a hair system" },
  { id: "other", label: "Other" },
];

/**
 * Why a hair system could not be fitted today, picked as the technician closes the fit with "Can't fit today"
 * (docs/decisions/0270-the-design-checks-api-side.md), as the prototype words them. Ops keep the list; these stand
 * until they save their own.
 */
export const NOT_FITTED_REASONS: readonly JobSheetItem[] = [
  { id: "piece_damaged", label: "Piece damaged" },
  { id: "wrong_piece", label: "Wrong piece" },
  { id: "client_changed_mind", label: "Client changed mind" },
  { id: "scalp_not_ready", label: "Scalp not ready" },
];

/**
 * Why a hair system failed: picked by the technician on a replacement it came off early for, and by ops as they mark
 * one failed or close a claim on one (docs/decisions/0273-why-a-hair-system-failed.md). Ops keep the list; these stand
 * until they save their own.
 */
export const FAILURE_REASONS: readonly JobSheetItem[] = [
  { id: "edges_lifting", label: "Edges lifting" },
  { id: "shedding", label: "Shedding" },
  { id: "base_torn", label: "Base torn" },
  { id: "colour_faded", label: "Colour faded" },
  { id: "client_damage", label: "Damaged by the client" },
  { id: "other", label: "Other" },
];

/**
 * What ops may set a list to. A checklist the technician cannot finish, or a
 * Partial with no reason to pick, would strand a job, so a list is never
 * empty; the checklist route takes twenty ticked at most; and a label is read
 * at arm's length, one to a row.
 */
export const JOB_SHEET_BOUNDS = {
  maxChecklistItems: 20,
  maxPartialReasons: 12,
  maxLostReasons: 12,
  maxNotFittedReasons: 12,
  maxFailureReasons: 12,
  maxLabel: 80,
} as const;
