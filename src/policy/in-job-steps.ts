// The steps of a job, one screen each, the order they run in, and the check that holds a phone to that order
// (docs/decisions/0038-offline-writes.md). Each step lands in src/domain/field/job-events.ts.

import type { VisitType } from "../config/visit-types.ts";
import { HOUR_MS } from "../lib/durations.ts";
import { takesProfile } from "./hair-profile.ts";
import { isOneOf } from "../lib/one-of.ts";

/** The five angles of a before or after set, in the order they are taken. */
export const PHOTO_ANGLES = ["front", "top", "left", "right", "hair"] as const;
export type PhotoAngle = (typeof PHOTO_ANGLES)[number];

/**
 * Every step, after the job is started, in the order a service visit runs those it takes; a fit runs FIT_STEPS.
 * A step may be sent again (the phone replays its outbox), but never before
 * the one ahead of it: the server checks the order so a job sheet cannot be
 * closed out of an empty screen.
 */
const JOB_STEPS = ["before_photos", "checklist", "consumables", "piece", "after_photos", "outcome"] as const;
type JobStep = (typeof JOB_STEPS)[number];

/** Every kind of event the phone's outbox can carry, in the order they happen. */
export const JOB_EVENT_KINDS = ["check_in", "start", ...JOB_STEPS] as const;
export type JobEventKind = (typeof JOB_EVENT_KINDS)[number];

/**
 * "The piece: replacement jobs only." A first fit takes the step as well, since it fits the client's first piece
 *.
 */
const PIECE_STEP_TYPES = ["replacement", "first_fit"] as const;

/**
 * A fit chooses and checks its hair system first, at the piece step, so a fit that cannot go ahead ("Can't fit today")
 * closes before anything is used from the kit. A consultation and fit in one visit runs every step, however it closed:
 * its piece step records the product the client chose, or that they decided against the fit, and its checklist then
 * lists the fit's items only for a client who is being fitted.
 */
const FIT_STEPS: readonly JobStep[] = ["before_photos", "piece", "checklist", "consumables", "after_photos", "outcome"];

/**
 * The steps this visit type runs, in order. A consultation looks and measures: it takes no photographs after, and uses
 * nothing from the kit (docs/decisions/0240-consultation-rules-and-inches.md).
 */
export function stepsFor(type: VisitType, oneVisit = false): JobStep[] {
  if (oneVisit || isOneOf(PIECE_STEP_TYPES, type)) return [...FIT_STEPS];
  const consultation = type === "consultation";
  return JOB_STEPS.filter(
    (step) => step !== "piece" && !(consultation && (step === "after_photos" || step === "consumables")),
  );
}

/** Whether this visit's job takes the step at all. */
export function takesStep(step: JobStep, type: VisitType, oneVisit = false): boolean {
  return stepsFor(type, oneVisit).includes(step);
}

/**
 * The client's hair profile, a screen of the card at a consultation, a one visit, a first fit and a service of a patch
 * we did not supply (src/policy/hair-profile.ts). It lands in its own table, not as a job event, so the order the API holds a phone's
 * events to leaves it out, and a phone that never sends it holds nothing back
 * (docs/decisions/0106-a-clients-hair-profile.md).
 */
export const PROFILE_STEP = "profile";

/**
 * The client's sign-off of a fit (docs/decisions/0254-client-signs-off-the-fit.md), a screen of the card before the
 * outcome at a first fit, a replacement and a one visit. It lands in its own table, as the profile does, so the order
 * the API holds a phone's events to leaves it out; the outcome holds a fit's close to it instead.
 */
export const SIGN_OFF_STEP = "sign_off";

/** Every screen a card's steps can name: the job's events, the profile and the sign-off. */
export const CARD_STEPS = [...JOB_EVENT_KINDS, PROFILE_STEP, SIGN_OFF_STEP] as const;
export type CardStep = (typeof CARD_STEPS)[number];

/**
 * The screens the card runs, in order: the visit type's steps, with the profile just before the after photographs,
 * or before the outcome where there are none.
 */
export function cardStepsFor(
  type: VisitType,
  oneVisit = false,
  ownPatch = false,
): (JobStep | typeof PROFILE_STEP | typeof SIGN_OFF_STEP)[] {
  const steps: (JobStep | typeof PROFILE_STEP | typeof SIGN_OFF_STEP)[] = stepsFor(type, oneVisit);
  if (takesProfile(type, oneVisit, ownPatch)) {
    const profileBefore = steps.includes("after_photos") ? "after_photos" : "outcome";
    steps.splice(steps.indexOf(profileBefore), 0, PROFILE_STEP);
  }
  if (oneVisit || isOneOf(PIECE_STEP_TYPES, type)) steps.splice(steps.indexOf("outcome"), 0, SIGN_OFF_STEP);
  return steps;
}

/** The steps a technician may still put right once the job has closed, and for how long after the close. */
const CORRECTED_AFTER_CLOSE: ReadonlySet<JobEventKind> = new Set(["checklist", "consumables"]);
const CORRECTION_WINDOW_MS = HOUR_MS;

/**
 * Whether a step may land on a job that has closed: only a corrected checklist or count of what was used, within the
 * hour after the close.
 */
export function landsAfterClose(kind: JobEventKind, closedAt: Date, now: Date): boolean {
  if (!CORRECTED_AFTER_CLOSE.has(kind)) return false;
  return now.getTime() - closedAt.getTime() < CORRECTION_WINDOW_MS;
}

/**
 * The steps ops may send back to the technician with why (docs/decisions/0246-closed-and-sent-back.md): those that
 * land again in place of the one before, the checklist and the count of what was used, and the photographs, each
 * angle taken again in place of its first take. The hair system is not: a piece landing again leaves the first one
 * fitted in the records, and its unit in the kit.
 */
export const SENT_BACK_KINDS = ["before_photos", "checklist", "consumables", "after_photos"] as const;
export type SentBackKind = (typeof SENT_BACK_KINDS)[number];

/**
 * Whether a close the phone sent again may still leave its note and alert (docs/decisions/0242-client-record.md): within
 * the hour after the close, as a correction lands.
 */
export function closeNotesLand(closedAt: Date, now: Date): boolean {
  return now.getTime() - closedAt.getTime() < CORRECTION_WINDOW_MS;
}

/** A fit's way out at its piece step, "Can't fit today": its outcome's partial reason, which ops do not keep. */
export const NO_PIECE = "no_piece";

/** A service's way out at its checklist, "Can't be serviced" (docs/decisions/0406-service-your-own-patch.md). */
export const CANNOT_SERVICE = "cannot_service";

/** Whether an outcome is "Can't be serviced", closing a service of a patch too worn to work on. */
const cannotService = (kind: JobEventKind, body: Record<string, unknown>): boolean =>
  kind === "outcome" && body.cannot_service === true;

/** Whether an outcome is "Can't fit today", closing a fit from its piece step. */
const cannotFit = (kind: JobEventKind, body: Record<string, unknown>): boolean =>
  kind === "outcome" && body.cannot_fit === true;

/**
 * The step an event takes the place of: "Can't fit today" closes the job where its piece is asked for, and "Can't be
 * serviced" where its checklist is, so each follows the step before that one. Any other is its own.
 */
function closesFrom(kind: JobEventKind, body: Record<string, unknown>, wanted: readonly JobEventKind[]): JobEventKind {
  if (cannotFit(kind, body) && wanted.includes("piece")) return "piece";
  return cannotService(kind, body) ? "checklist" : kind;
}

/** Whether an event closes the job as a no-show (src/policy/no-show.ts). */
export const isNoShow = (kind: JobEventKind, body: Record<string, unknown>): boolean =>
  kind === "outcome" && body.outcome === "no_show";

/**
 * The step this one must follow, given the kinds the job has landed; null when it may land now. A check-in comes
 * first, then the start, then the steps in their order. A no-show closes a job that was never started, so it needs
 * only the check-in its wait ran from.
 */
export function stepBefore({
  kind,
  type,
  done,
  body,
  oneVisit = false,
}: {
  kind: JobEventKind;
  type: VisitType;
  done: ReadonlySet<string>;
  body: Record<string, unknown>;
  oneVisit?: boolean;
}): JobEventKind | null {
  if (kind === "check_in") return null;
  if (kind === "start" || isNoShow(kind, body)) return done.has("check_in") ? null : "check_in";
  if (!done.has("start")) return "start";
  const wanted: readonly JobEventKind[] = stepsFor(type, oneVisit);
  const position = wanted.indexOf(closesFrom(kind, body, wanted));
  if (position <= 0) return null;
  const previous = wanted[position - 1];
  return previous === undefined || done.has(previous) ? null : previous;
}
