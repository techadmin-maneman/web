// One job's card for the technician (./tech-jobs.ts): locked, the time, type and sector only; unlocked the day
// before, the client, the address, the pieces, the last visit, the hair profile and what a one visit offers.

import { isFitted } from "../visits/client-visits.ts";
import { type RescheduleAsked, rescheduleAskedOf } from "../dispatch/reschedule-requests.ts";
import { asksBirthYear, takesProfile } from "../../policy/hair-profile.ts";
import { firstNameOf } from "../../lib/names.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { cardStepsFor, SIGN_OFF_STEP, type CardStep, type JobEventKind } from "../../policy/in-job-steps.ts";
import { signOffOf, type SignOff } from "./sign-offs.ts";
import { fitApprovalOf, type FitApproval } from "../money/fit-approvals.ts";
import type { OwnPatchAcceptance } from "../clients/own-patch.ts";
import { ownPatchOf } from "../money/changed-demos.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { noShowWaitEnds, type Waits } from "../../policy/no-show.ts";
import { unlocked } from "../../policy/job-visibility.ts";
import type { Decision } from "../../policy/one-visit.ts";
import { loadSlotSchedule } from "../booking/slot-times.ts";
import { offeredProducts } from "../booking/services.ts";
import { type PhoneClock, earliestCheckIn } from "../../policy/phone-clock.ts";
import { latestProfile, type HairProfile } from "../clients/hair-profiles.ts";
import { profileTakenAt } from "../clients/profile-taken.ts";
import { paymentLinkOf, type JobPaymentLink } from "./job-payment-link.ts";
import { jobAdvanceOf, type JobAdvance } from "./job-advance.ts";
import { alertsForTechnician, type TechnicianAlert } from "../clients/client-alerts.ts";
import { birthYearOf } from "../clients/birth-year.ts";
import { serviceIntervalOf, type ServiceIntervalOf } from "../clients/service-interval.ts";
import { currentPatchOf, patchSeen, type PatchSeen } from "../clients/current-patch.ts";
import { handoffFor, type Handoff } from "../clients/handoff-notes.ts";
import { sentBackOf, type SentBack } from "./step-send-backs.ts";
import { afterPhotosOf, historyCountOf, type HistoryCount, type HistoryPhoto } from "./client-history.ts";
import { codeOnVisit, type VisitCode } from "../money/discount-code-uses.ts";
import { decisionAtVisit } from "../visits/one-visit.ts";
import { evidenceMessage, messageStateOf } from "../no-shows/no-shows.ts";
import { piecesOf, type Piece } from "../inventory/pieces.ts";
import {
  addressOf,
  SELECT_JOB,
  listingOf,
  stateOf,
  type JobAddress,
  type JobRow,
  type JobState,
  type JobSummary,
} from "./tech-jobs.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { latestArrival } from "../visits/check-ins.ts";

interface JobClient {
  readonly name: string;
  readonly mobile: string;
  readonly note: string | null;
  /** Whether they take messages about their visits on WhatsApp, which the card's presets go as. */
  readonly whatsapp: boolean;
}

/** One of the client's pieces, as the job card and the piece step's list show it. */
interface CardPiece {
  readonly piece_code: string;
  readonly base: string | null;
  readonly supplier_lot: string | null;
  /** YYYY-MM-DD. */
  readonly fitted_at: string | null;
  /** YYYY-MM-DD. */
  readonly replacement_due_at: string | null;
  readonly failed_at: string | null;
  readonly failure_reason: string | null;
  readonly replaced_at: string | null;
}

/** The client's visit before this one that has after photographs: the hair profile's "Last visit 22 Aug". */
interface LastVisit {
  /** YYYY-MM-DD, in India. */
  readonly date: string;
  /** The first name of the technician who did it. */
  readonly technician: string | null;
}

interface JobProgress extends JobState {
  readonly checked_in_at: string | null;
  /**
   * When the job may close as a no-show, from the check-in the server holds, so
   * a phone that lost its own copy still knows (src/policy/no-show.ts).
   */
  readonly wait_ends_at: string | null;
  /** How far from the door that check-in was; null when nothing was measured. */
  readonly distance_m: number | null;
  /** The steps sent so far, in the order they reached us: the job's events, and the profile once it is recorded. */
  readonly steps_done: CardStep[];
}

/** Where the client's WhatsApp stands: still going, sent, or on their phone. */
export const REMINDER_STATES = ["on_its_way", "sent", "delivered"] as const;
type ReminderState = (typeof REMINDER_STATES)[number];

interface JobDetail extends JobSummary {
  /** Null while the job is locked. */
  readonly address: JobAddress | null;
  readonly access_notes: string | null;
  readonly client: JobClient | null;
  readonly progress: JobProgress;
  /** How long this visit's type waits before a no-show may be closed, so a phone with no signal can count it. */
  readonly no_show_wait_min: number;
  /** The earliest moment the job takes a check-in or a start. */
  readonly checkin_from: string;
  /** The client's pieces, newest fit first; null while the job is locked. */
  readonly pieces: CardPiece[] | null;
  readonly last_visit: LastVisit | null;
  /** The day-before WhatsApp, or the arrival one, that went or is going to the client, and when it reached their phone. */
  readonly reminder: { readonly state: ReminderState; readonly delivered_at: string | null } | null;
  /**
   * On a visit that takes the profile (a consultation, a one visit and a first fit), the products by name: the first
   * fit's services offered that day, which the one visit's client chooses from and the profile step names.
   */
  readonly products: Product[];
  /** On a one visit closed as done, or a demo changed into a service, the link the client pays by, and whether they have. */
  readonly payment_link: JobPaymentLink | null;
  /** On a one visit, the discount code already on it; never what it takes off. */
  readonly discount_code: JobCode | null;
  /** On a one visit, what the client decided as the piece step recorded it; null before that step landed. */
  readonly client_choice: Decision | null;
  /** The client's hair profile as it stands; null while the job is locked, or before one is recorded. */
  readonly profile: HairProfile | null;
  /** At a demo, the year they were born; null until someone asks them, at any other visit, or while locked. */
  readonly birth_year: number | null;
  /** The client's alerts, which every technician reads before they start; none while the job is locked. */
  readonly client_alerts: TechnicianAlert[];
  /** The patch they wear that is not ours, as last recorded; null until it is, once we have fitted them, or while locked. */
  readonly current_patch: PatchSeen | null;
  /** At a service visit, the client's own days between service visits and their package's; null at any other, or while locked. */
  readonly service_every: ServiceIntervalOf | null;
  /** The note the last technician left for this visit's; null while the job is locked, or where none was left. */
  readonly handoff: (Handoff & { readonly photos: HistoryPhoto[] }) | null;
  /** How many of the client's visits closed before this one, and when the first was; null while the job is locked. */
  readonly client_visits: HistoryCount | null;
  /** The screens this job runs, in order: its type's steps, and the profile where it takes one and has a client. */
  readonly steps: CardStep[];
  /** The steps ops sent back to the technician, with why, not yet landed again. */
  readonly sent_back: SentBack[];
  /** The technician's open ask that ops move the visit; null for none. */
  readonly reschedule_asked: RescheduleAsked | null;
  /** Where the visit was booked: the client's app, the site, or ops; null while locked, or booked before it was kept. */
  readonly booked_via: BookedVia | null;
  /** A fit's sign-off as it stands (docs/decisions/0254-client-signs-off-the-fit.md); null before it is asked. */
  readonly sign_off: SignOff | null;
  /**
   * On a one visit, whether its client approves and pays for the hair system in their app before the fit starts, and
   * that approval as it stands, never an amount (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).
   */
  readonly pay_before_fit: boolean;
  readonly fit_approval: FitApproval | null;
  /** On the service of a patch we did not supply, whether the client has accepted its line; null for any other visit. */
  readonly own_patch: OwnPatchAcceptance | null;
  /** A demo its technician may change into that service: its client never fitted by us, and online payment on. */
  readonly may_be_service: boolean;
  /** On a demo, an advance on the client's fit: what one would ask for, or where theirs stands; null on any other visit. */
  readonly advance: JobAdvance | null;
}

/** A one visit's discount code, and who gave it: the client as they booked, ops, or the technician. */
interface JobCode {
  readonly code: string;
  readonly given_by: VisitCode["givenBy"];
}

/** A product the client may choose at a one visit: a first fit's service, by its tier and its name. */
interface Product {
  readonly tier: string;
  readonly name: string;
}

/** The card's steps, the sign-off only where clients sign off a fit in their app, and that sign-off where it is one. */
async function stepsOf(
  db: D1Database,
  job: Pick<JobRow, "id" | "type" | "tier" | "one_visit">,
  clientSignOff: boolean,
) {
  const onCard = cardStepsFor(job.type, job.one_visit !== null, isOwnPatch(job.type, job.tier));
  const steps = onCard.filter((step) => clientSignOff || step !== SIGN_OFF_STEP);
  return { steps, sign_off: steps.includes(SIGN_OFF_STEP) ? await signOffOf(db, job.id) : null };
}

/** A one visit's own parts of the card: its link, its code, the client's choice, and paying before the fit. */
async function oneVisitPartsOf(db: D1Database, oneVisitId: string | null, payBeforeFit: boolean, now: Date) {
  if (oneVisitId === null) {
    return { payment_link: null, discount_code: null, client_choice: null, pay_before_fit: false, fit_approval: null };
  }
  const [paymentLink, discountCode, clientChoice, approval] = await Promise.all([
    paymentLinkOf(db, oneVisitId, now),
    jobCodeOf(db, oneVisitId),
    decisionAtVisit(db, oneVisitId),
    fitApprovalOf(db, oneVisitId),
  ]);
  return {
    payment_link: paymentLink,
    discount_code: discountCode,
    client_choice: clientChoice,
    pay_before_fit: payBeforeFit,
    fit_approval: approval,
  };
}

/**
 * Where the client's acceptance stands on the service of a patch we did not supply, and, where it was a demo, its
 * payment link; nothing for any other visit.
 */
async function ownPatchPartOf(
  db: D1Database,
  row: JobRow,
  now: Date,
): Promise<{ own_patch: OwnPatchAcceptance | null; payment_link?: JobPaymentLink | null }> {
  if (!isOwnPatch(row.type, row.tier)) return { own_patch: null };
  const standing = await ownPatchOf(db, { personId: row.person_id, appointmentId: row.id, now });
  if (standing.price === null) return { own_patch: standing };
  return { own_patch: standing, payment_link: await paymentLinkOf(db, row.id, now) };
}

/**
 * One job of this technician's, with everything the day-before unlock allows. Each read is a trip to D1 and back, so
 * the reads that need nothing from each other go together: the job and the day's times, then all the job leads to.
 */
export async function jobDetail(
  db: D1Database,
  options: {
    technicianId: string;
    jobId: string;
    now: Date;
    unlockHour: number;
    /** The arrival window after a start, in minutes (booking_rules). */
    arrivalMinutes: number;
    waits: Waits;
    phoneClock: PhoneClock;
    /** Whether clients sign off a fit in their app; without, the card has no sign-off. */
    clientSignOff: boolean;
    /** Whether a one visit's client pays for the fit in their app before it starts. */
    payBeforeFit: boolean;
    /** Whether clients pay online, as a demo changed into a service is paid for. */
    paysOnline: boolean;
    /** How far ahead clients may book, which a client's own service days never pass. */
    horizon: number;
  },
): Promise<JobDetail | null> {
  const [row, schedule] = await Promise.all([
    db.prepare(`${SELECT_JOB} AND a.id = ?2`).bind(options.technicianId, options.jobId).first<JobRow>(),
    loadSlotSchedule(db),
  ]);
  if (row === null) return null;
  const type = row.type;
  const oneVisit = row.one_visit !== null;
  const windowStart = new Date(row.window_start);
  const job = { id: row.id, type, windowStart, technicianId: options.technicianId };
  const demo = type === "consultation" && !oneVisit;
  // The advance names the hair patch recommended on the client's profile, so it waits for the profile's own unlock.
  const open = unlocked(windowStart, options.now, options.unlockHour);
  const [progress, products, oneVisitParts, ownPatch, fitted, sentBack, unlockedParts, advance] = await Promise.all([
    progressOf(db, job, options.waits),
    takesProfile(type, oneVisit) ? productsOn(db, indiaDate(windowStart)) : [],
    oneVisitPartsOf(db, oneVisit ? row.id : null, options.payBeforeFit, options.now),
    ownPatchPartOf(db, row, options.now),
    demo && options.paysOnline ? isFitted(db, row.person_id) : true,
    sentBackOf(db, row.id),
    open ? unlockedPartsOf(db, row, options.horizon) : null,
    demo && open ? jobAdvanceOf(db, row.person_id, options.now) : null,
  ]);
  const summary = listingOf({
    row,
    now: options.now,
    unlockHour: options.unlockHour,
    arrivalMinutes: options.arrivalMinutes,
    schedule,
    progress,
  });
  const locked = {
    ...summary,
    ...WITHHELD,
    address: null,
    access_notes: null,
    client: null,
    progress,
    no_show_wait_min: options.waits[type],
    checkin_from: earliestCheckIn(windowStart, options.phoneClock).toISOString(),
    products,
    ...oneVisitParts,
    ...ownPatch,
    may_be_service: !fitted,
    advance,
    sent_back: sentBack,
    reschedule_asked: await rescheduleAskedOf(db, row.id),
    ...(await stepsOf(db, row, options.clientSignOff)),
  };
  if (unlockedParts === null) return locked;
  return {
    ...locked,
    address: addressOf(row),
    access_notes: row.access_notes,
    client:
      row.client_name === null || row.client_mobile === null
        ? null
        : {
            name: row.client_name,
            mobile: row.client_mobile,
            note: row.client_note,
            whatsapp: row.client_whatsapp === 1,
          },
    ...unlockedParts,
  };
}

/** Where a visit was made: the first hold booked as it, by where it was held. */
export const BOOKED_VIA = ["app", "site", "whatsapp", "ops"] as const;
type BookedVia = (typeof BOOKED_VIA)[number];

async function bookedViaOf(db: D1Database, visitId: string): Promise<BookedVia | null> {
  const row = await db
    .prepare(
      `SELECT booked_from FROM slot_holds WHERE appointment_id = ?1 AND state = 'booked'
       ORDER BY created_at, rowid LIMIT 1`,
    )
    .bind(visitId)
    .first<{ booked_from: BookedVia | null }>();
  return row?.booked_from ?? null;
}

/**
 * What only an unlocked card carries beyond the job's own row: the client's pieces, profile and alerts, their last
 * visit, the note left for this one, where it was booked, and at a service visit how often they are serviced.
 */
type UnlockedParts = Pick<
  JobDetail,
  | "pieces"
  | "last_visit"
  | "reminder"
  | "profile"
  | "birth_year"
  | "client_alerts"
  | "handoff"
  | "client_visits"
  | "booked_via"
  | "current_patch"
  | "service_every"
>;

/** The same, of a card still locked: nothing said. */
const WITHHELD: UnlockedParts = {
  pieces: null,
  last_visit: null,
  reminder: null,
  profile: null,
  birth_year: null,
  client_alerts: [],
  handoff: null,
  client_visits: null,
  booked_via: null,
  current_patch: null,
  service_every: null,
};

async function unlockedPartsOf(db: D1Database, row: JobRow, horizon: number): Promise<UnlockedParts> {
  const job = { personId: row.person_id, id: row.id, startsAt: row.window_start };
  const asked = asksBirthYear(row.type, row.one_visit !== null);
  const [pieces, lastVisit, reminder, profile, alerts, handoff, visits, bookedVia, current, year, every] =
    await Promise.all([
      piecesOf(db, row.person_id),
      lastVisitOf(db, row),
      reminderOf(db, row.id),
      latestProfile(db, row.person_id),
      alertsForTechnician(db, row.person_id),
      handoffFor(db, job),
      historyCountOf(db, job),
      bookedViaOf(db, row.id),
      currentPatchOf(db, row.person_id),
      asked ? birthYearOf(db, row.person_id) : null,
      row.type === "service" ? serviceIntervalOf(db, row.person_id, horizon) : null,
    ]);
  return {
    pieces: pieces.map(cardPiece),
    last_visit: lastVisit,
    reminder,
    profile,
    birth_year: year,
    client_alerts: alerts,
    handoff: handoff === null ? null : { ...handoff, photos: await afterPhotosOf(db, row.id, handoff.visit_id) },
    client_visits: visits,
    booked_via: bookedVia,
    current_patch: patchSeen(current),
    service_every: every,
  };
}

/** The products offered on a visit's day: the hair systems offered and priced then, in ops' order. */
async function productsOn(db: D1Database, date: string): Promise<Product[]> {
  return (await offeredProducts(db, date)).map((service) => ({
    tier: service.tier,
    name: service.name,
  }));
}

async function jobCodeOf(db: D1Database, appointmentId: string): Promise<JobCode | null> {
  const code = await codeOnVisit(db, appointmentId);
  return code === null ? null : { code: code.code, given_by: code.givenBy };
}

/** Dates as the piece lookup names them: the fitted and due dates are days, the failure an instant. */
function cardPiece(piece: Piece): CardPiece {
  return {
    piece_code: piece.piece_code,
    base: piece.base,
    supplier_lot: piece.supplier_lot,
    fitted_at: piece.fitted_at === null ? null : piece.fitted_at.slice(0, 10),
    replacement_due_at: piece.replacement_due_at === null ? null : piece.replacement_due_at.slice(0, 10),
    failed_at: piece.failed_at,
    failure_reason: piece.failure_reason,
    replaced_at: piece.replaced_at,
  };
}

interface EarlierVisit {
  id: string;
  window_start: string;
  technician: string | null;
}

/** The client's latest visit before this one that has an after set, and who did it. */
async function lastVisit(db: D1Database, job: JobRow): Promise<EarlierVisit | null> {
  return db
    .prepare(
      `SELECT a.id, a.window_start, t.name AS technician FROM appointments a
       JOIN photo_sets s ON s.appointment_id = a.id AND s.phase = 'after'
       LEFT JOIN technicians t ON t.id = a.technician_id
       WHERE a.person_id = ?1 AND a.id <> ?2 AND a.deleted_at IS NULL AND a.window_start < ?3
       ORDER BY a.window_start DESC LIMIT 1`,
    )
    .bind(job.person_id, job.id, job.window_start)
    .first<EarlierVisit>();
}

async function lastVisitOf(db: D1Database, row: JobRow): Promise<LastVisit | null> {
  const visit = await lastVisit(db, row);
  if (visit === null) return null;
  return {
    date: indiaDate(new Date(visit.window_start)),
    technician: visit.technician === null ? null : firstNameOf(visit.technician),
  };
}

/**
 * The WhatsApp ops read the receipt of on a no-show (src/domain/no-shows/no-shows.ts): delivered, sent, or still on its
 * way, as an arrival notice is the moment the technician checks in; one WhatsApp refused reads as sent and never
 * delivered, which it is; null where none went, or one was skipped or failed to send.
 */
async function reminderOf(db: D1Database, appointmentId: string): Promise<JobDetail["reminder"]> {
  const message = await evidenceMessage(db, appointmentId);
  if (message === null) return null;
  const state = messageStateOf(message);
  if (state === "delivered" || state === "sent") return { state, delivered_at: message.delivered_at };
  if (state === "not_delivered") return { state: "sent", delivered_at: null };
  if (message.state === "queued" || message.state === "waiting") return { state: "on_its_way", delivered_at: null };
  return null;
}

/**
 * What the phone has already sent for this job, from the events it landed. The check-in is the job's technician's
 * own, so one given the job after another checked in at it still has to arrive themselves.
 */
export async function progressOf(
  db: D1Database,
  job: { id: string; type: VisitType; windowStart: Date; technicianId: string },
  waits: Waits,
): Promise<JobProgress> {
  const [events, arrival, profileAt] = await Promise.all([
    db
      .prepare(
        `SELECT kind, body, occurred_at, received_at FROM job_events
         WHERE appointment_id = ?1 AND superseded = 0 ORDER BY received_at, rowid`,
      )
      .bind(job.id)
      .all<{ kind: JobEventKind; body: string; occurred_at: string; received_at: string }>(),
    latestArrival(db, job),
    profileTakenAt(db, job.id),
  ]);

  const { results } = events;
  const { started_at, outcome } = stateOf(results);
  return {
    checked_in_at: arrival?.at.toISOString() ?? null,
    wait_ends_at: arrival === null ? null : noShowWaitEnds(arrival, job.windowStart, job.type, waits).toISOString(),
    distance_m: arrival?.distanceM ?? null,
    started_at,
    steps_done: stepsDone(results, profileAt),
    outcome,
  };
}

/** The steps that have reached us, in the order they did: the job's events after the start, and the profile. */
function stepsDone(
  events: readonly { kind: JobEventKind; received_at: string }[],
  profileAt: string | null,
): CardStep[] {
  const steps: { step: CardStep; at: string }[] = events
    .filter((event) => event.kind !== "check_in" && event.kind !== "start")
    .map((event) => ({ step: event.kind, at: event.received_at }));
  if (profileAt !== null) steps.push({ step: "profile", at: profileAt });
  // A stable sort: steps that reached us in the same millisecond keep the order they were read in.
  return steps.sort((a, b) => a.at.localeCompare(b.at)).map((taken) => taken.step);
}
