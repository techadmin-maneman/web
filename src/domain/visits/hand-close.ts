// Ops closing a visit by hand, for work that only lived on a technician's phone that was lost before it sent anything.
// The visit moves to its outcome's status and its visits row is written in one batch with the audit entry, so a second
// close, or the phone's own close landing first, leaves the first standing. A one visit closed as done is then decided
// by the client's choice: the one at its piece step, as the phone's own close decides it, or, where the phone sent
// none, the one ops give, without which it does not close (docs/decisions/0401-what-was-fitted-is-asked.md): a piece
// step landing as ops close begins the close again from it, and is asked of ops where it says another. A no-show
// stands on the technician's check-in, once its wait has run out, as the phone's own does, and opens the case ops rule
// on.

import { unsignedByHand } from "../field/sign-offs.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { CLOSED_BY_HAND, needsSignOff } from "../../policy/sign-off.ts";
import { fitsToday, type Decision } from "../../policy/one-visit.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { VisitType } from "../../config/visit-types.ts";
import type { Waits } from "../../policy/no-show.ts";
import { offeredProducts, serviceOf } from "../booking/services.ts";
import { fitApprovalOf } from "../money/fit-approvals.ts";
import { advanceFreedFrom } from "../money/advance-fits.ts";
import { noShowReadiness, openNoShowCase } from "../no-shows/no-shows.ts";
import { latestArrival } from "./check-ins.ts";
import { auditStatementIfClosed, type AuditEntry } from "../platform/audit.ts";
import { closeOneVisit, decidedIfClosed, decisionAtVisit, type ClosingJob } from "./one-visit.ts";
import { tellLinkStopped, type LinkDeps } from "../money/payment-links.ts";
import { landedOutcome, piecesLanded } from "./visit-begun.ts";
import { closeVisit, durationOf, moveVisit, STEPS, type AppointmentStatus, type ClosedByHand } from "./visit-status.ts";
import { visitUpkeep } from "./visit-upkeep.ts";

type HandOutcome = "done" | "partial" | "no_show";

/** The status a visit closed by hand ends in, as its step moves it (STEPS). */
const CLOSES_AS = { done: "completed", partial: "terminated", no_show: "terminated" } as const satisfies Record<
  HandOutcome,
  AppointmentStatus
>;

interface HandClose {
  readonly appointmentId: string;
  readonly outcome: HandOutcome;
  /** When the work began and ended; a no-show gives none. */
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  /** What the client decided at a one visit, as ops were told it; null where they gave none. */
  readonly choice: Decision | null;
  readonly byHand: ClosedByHand;
  readonly audit: AuditEntry;
  /** The no-show waits in force, which ops set. */
  readonly waits: Waits;
  /** Whether clients sign off a fit in their app; without, a fit closed done by hand needs none. */
  readonly clientSignOff: boolean;
}

type HandClosed =
  | {
      readonly kind: "closed";
      readonly status: (typeof CLOSES_AS)[HandOutcome];
      readonly durationMinutes: number | null;
    }
  | {
      readonly kind: "refused";
      readonly code: "not_found" | "already_closed" | "too_early_to_close" | "bad_times" | "bad_choice" | "no_check_in";
    };

/** What closing a one visit by hand must say: the hair patch, of these, and whether the client has paid for it. */
export interface FitAsked {
  readonly hair_patches: { readonly tier: string; readonly name: string }[];
  readonly paid: boolean;
}

interface ClosingVisit {
  status: AppointmentStatus;
  person_id: string;
  technician_id: string | null;
  type: VisitType;
  window_start: string;
  one_visit: string | null;
  landed: string | null;
  /** How many piece steps had landed, counted before any is read. */
  pieces: number;
}

/** Times a close can stand on: the work began before it ended, on the visit's own day in India, and has ended by now. */
function timesFit(times: { startedAt: string; endedAt: string }, visitStart: string, now: Date): boolean {
  const day = indiaDate(new Date(visitStart));
  if (indiaDate(new Date(times.startedAt)) !== day || indiaDate(new Date(times.endedAt)) !== day) return false;
  if (Date.parse(times.startedAt) >= Date.parse(times.endedAt)) return false;
  return Date.parse(times.endedAt) <= now.getTime();
}

/**
 * What ops must say of a one visit's fit to close it as done: one of the hair patches offered that day, or the one the
 * client has paid for in the app. Null where nothing is asked: any other visit, or one whose piece step reached us.
 */
export async function fitAskedOf(db: D1Database, appointmentId: string): Promise<FitAsked | null> {
  const visit = await db
    .prepare("SELECT one_visit, window_start FROM appointments WHERE id = ?1 AND deleted_at IS NULL")
    .bind(appointmentId)
    .first<{ one_visit: string | null; window_start: string }>();
  if (visit?.one_visit !== "booked" || (await decisionAtVisit(db, appointmentId)) !== null) return null;
  const [offered, approval] = await Promise.all([
    offeredProducts(db, indiaDate(new Date(visit.window_start))),
    fitApprovalOf(db, appointmentId),
  ]);
  const paid = approval !== null && !approval.refunded && ["paid", "free"].includes(approval.state);
  if (!paid) return { hair_patches: offered.map(({ tier, name }) => ({ tier, name })), paid };
  // The one they paid for, offered still or not.
  const product = approval.product;
  const service = await serviceOf(db, "first_fit", product);
  return { hair_patches: [{ tier: product, name: service?.name ?? product }], paid };
}

/** Whether two decisions come to the same: the same hair patch fitted, or to be, or none. */
function sameDecision(one: Decision, other: Decision): boolean {
  const [a, b] = [decisionAudited(one), decisionAudited(other)];
  return a.decision === b.decision && a.product === b.product;
}

/**
 * A one visit's decision: its piece step's, else the one ops give; "bad_choice" where it needs one and has none, or
 * where the technician's phone has recorded another than ops chose, who are then asked to close it knowing so.
 */
async function decisionToClose(db: D1Database, close: HandClose): Promise<Decision | "bad_choice" | null> {
  const { choice } = close;
  const asked = await fitAskedOf(db, close.appointmentId);
  if (asked === null) {
    const recorded = await decisionAtVisit(db, close.appointmentId);
    return choice === null || recorded === null || sameDecision(choice, recorded) ? recorded : "bad_choice";
  }
  if (choice === null) return "bad_choice";
  if ("declined" in choice) return choice;
  return asked.hair_patches.some((each) => each.tier === choice.product) ? choice : "bad_choice";
}

/**
 * Whether a fit closed by hand as done needed the client's sign-off (src/policy/sign-off.ts): one with none on record
 * is then recorded as declined, ops' close as why, so Care are given its Tasks row as for any fit closed without one.
 */
const needsSignOffByHand = (visit: ClosingVisit, decision: Decision | null): boolean =>
  needsSignOff(visit.type, visit.one_visit === null ? null : { fitsToday: decision !== null && fitsToday(decision) });

/** The hair patch whose first fit is to be booked, by its tier. */
const pickOf = (decision: Decision): string | null => ("fit_later" in decision ? decision.product : null);

/** The decision a close went by, as its audit entry says it: the money that follows goes by it too. */
function decisionAudited(decision: Decision | null): NonNullable<AuditEntry["detail"]> {
  if (decision === null) return {};
  if ("declined" in decision) return { decision: "declined" };
  return { decision: fitsToday(decision) ? "fitted" : "fit_later", product: decision.product };
}

/** What a one visit that fitted nothing leaves on its record, as a consultation's close: going ahead, with their pick. */
function aheadOf(decision: Decision | null): {
  readonly goingAhead: boolean | null;
  readonly pickedTier: string | null;
} {
  if (decision === null || fitsToday(decision)) return { goingAhead: null, pickedTier: null };
  return { goingAhead: "fit_later" in decision, pickedTier: pickOf(decision) };
}

/** Whether a piece step landed since `counted` were. */
const pieceSince = async (db: D1Database, appointmentId: string, counted: number): Promise<boolean> =>
  (await db
    .prepare(`SELECT ${piecesLanded("?1")} AS n`)
    .bind(appointmentId)
    .first<number>("n")) !== counted;

async function tellOfLateFit(db: D1Database, deps: LinkDeps, visitId: string): Promise<void> {
  const recorded = await decisionAtVisit(db, visitId);
  if (recorded === null || !fitsToday(recorded)) return;
  await deps.alertOnce({ key: `fit_undone:${visitId}`, message: ALERT_WORDS.fit_undone({ visit: visitId }) });
}

/**
 * What a one visit closed as done then comes to: its payment link, or what was paid given back. The close stands
 * whatever becomes of it, and cannot be made again: Finance are told of a link that may not have been made, and a
 * payment to give back is on the Tasks board. A fit the phone recorded just as the visit closed on another word charges
 * nothing, as one it takes back itself does, so ops are told.
 */
async function settleOneVisit(db: D1Database, deps: LinkDeps, job: ClosingJob, now: Date): Promise<void> {
  const { said = null } = job;
  try {
    await closeOneVisit(db, deps, job, now);
    if (said !== null && !fitsToday(said)) await tellOfLateFit(db, deps, job.id);
  } catch (error) {
    deps.log.error("one_visit_unsettled", { appointment_id: job.id, error });
    if (said !== null && fitsToday(said)) await tellLinkStopped(deps, job);
  }
}

/** Whose visit it is; null for one not found. */
export async function personOfVisit(db: D1Database, visitId: string): Promise<string | null> {
  const visit = await db
    .prepare("SELECT person_id FROM appointments WHERE id = ?1")
    .bind(visitId)
    .first<{ person_id: string }>();
  return visit?.person_id ?? null;
}

/** Closes the visit as ops say it went, once: refused for a visit already closed, still to come, or not ours. */
export async function closeByHand(db: D1Database, deps: LinkDeps, close: HandClose, now: Date): Promise<HandClosed> {
  const visit = await db
    .prepare(
      `SELECT a.status, a.person_id, a.technician_id, a.type, a.window_start, a.one_visit, ${landedOutcome("a")} AS landed,
         ${piecesLanded("a.id")} AS pieces
       FROM appointments a
       WHERE a.id = ?1 AND a.deleted_at IS NULL`,
    )
    .bind(close.appointmentId)
    .first<ClosingVisit>();
  if (visit === null) return { kind: "refused", code: "not_found" };
  const windowStart = visit.window_start;
  const step = STEPS[close.outcome];
  if (!step.from.includes(visit.status) || visit.landed !== null) return { kind: "refused", code: "already_closed" };
  if (Date.parse(windowStart) > now.getTime()) return { kind: "refused", code: "too_early_to_close" };
  if (close.outcome === "no_show") return closeAsNoShow(db, close, visit, now);
  const { startedAt, endedAt } = close;
  if (startedAt === null || endedAt === null) return { kind: "refused", code: "bad_times" };
  const times = { startedAt, endedAt };
  if (!timesFit(times, windowStart, now)) return { kind: "refused", code: "bad_times" };
  const oneVisit = close.outcome === "done" && visit.one_visit !== null;
  const decision = oneVisit ? await decisionToClose(db, close) : null;
  if (decision === "bad_choice") return { kind: "refused", code: "bad_choice" };

  const at = now.toISOString();
  const unsigned =
    close.outcome === "done" && close.clientSignOff && needsSignOffByHand(visit, decision)
      ? [
          unsignedByHand(db, {
            appointmentId: close.appointmentId,
            technicianId: visit.technician_id,
            reason: CLOSED_BY_HAND,
            guaranteeDays: (await readOpsInputs(db, now)).guaranteeDays,
            at,
            by: close.byHand.by,
          }),
        ]
      : [];
  const [moved] = await db.batch([
    moveVisit(
      db,
      oneVisit ? { id: close.appointmentId, pieces: visit.pieces } : close.appointmentId,
      close.outcome,
      at,
    ),
    closeVisit({
      db,
      appointmentId: close.appointmentId,
      outcome: close.outcome,
      times,
      partialReason: null,
      ...aheadOf(decision),
      at,
      byHand: close.byHand,
    }),
    auditStatementIfClosed(
      db,
      { ...close.audit, detail: { ...close.audit.detail, ...decisionAudited(decision) } },
      now,
      close.appointmentId,
    ),
    ...(decision === null
      ? []
      : [decidedIfClosed(db, { appointmentId: close.appointmentId, by: close.byHand.by, at }, decision)]),
    ...unsigned,
    advanceFreedFrom(db, close.appointmentId, at),
    ...visitUpkeep(db, { visits: [close.appointmentId] }, at),
  ]);
  if (moved === undefined || moved.meta.changes === 0) {
    const said = oneVisit && (await pieceSince(db, close.appointmentId, visit.pieces));
    return said ? closeByHand(db, deps, close, now) : { kind: "refused", code: "already_closed" };
  }
  if (oneVisit) {
    const job = { id: close.appointmentId, personId: visit.person_id, windowStart: new Date(windowStart) };
    await settleOneVisit(db, deps, { ...job, said: decision }, now);
  }
  return { kind: "closed", status: CLOSES_AS[close.outcome], durationMinutes: durationOf(times) };
}

/** A no-show closed by hand: the technician's check-in and its wait, as the phone's own close, and the case opened. */
async function closeAsNoShow(db: D1Database, close: HandClose, visit: ClosingVisit, now: Date): Promise<HandClosed> {
  const technicianId = visit.technician_id;
  const checkIn = technicianId === null ? null : await latestArrival(db, { id: close.appointmentId, technicianId });
  const job = { windowStart: new Date(visit.window_start), type: visit.type };
  const readiness = noShowReadiness(checkIn, job, now, close.waits);
  if (readiness.kind === "no_check_in") return { kind: "refused", code: "no_check_in" };
  if (readiness.kind === "too_early") return { kind: "refused", code: "too_early_to_close" };
  // As the phone's own no-show: never started, ended when it closed.
  const at = now.toISOString();
  const times = { startedAt: null, endedAt: at };
  const [moved] = await db.batch([
    moveVisit(db, close.appointmentId, "no_show", at),
    closeVisit({
      db,
      appointmentId: close.appointmentId,
      outcome: "no_show",
      times,
      partialReason: null,
      at,
      byHand: close.byHand,
    }),
    auditStatementIfClosed(db, close.audit, now, close.appointmentId),
    advanceFreedFrom(db, close.appointmentId, at),
    ...visitUpkeep(db, { visits: [close.appointmentId] }, at),
  ]);
  if (moved === undefined || moved.meta.changes === 0) return { kind: "refused", code: "already_closed" };
  await openNoShowCase(db, {
    appointmentId: close.appointmentId,
    checkIn: readiness.checkIn,
    waitStartsAt: readiness.waitStartsAt,
    waitEndsAt: readiness.waitEndsAt,
    now,
  });
  return { kind: "closed", status: CLOSES_AS.no_show, durationMinutes: null };
}
