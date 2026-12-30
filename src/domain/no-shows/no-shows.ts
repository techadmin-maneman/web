// The client is not home (src/policy/no-show.ts).
//
// The wait starts at check-in and runs the visit type's minutes ops set (NO_SHOW_WAIT_MIN), and a visit cannot be
// closed as a no-show before it ends. The server enforces the wait, not the screen, and on its own clock as well as the
// phone's (docs/decisions/0065-a-technicians-writes-reach-fsm.md).
//
// Ops then have three facts: the check-in time, its distance from the address, and the delivery receipt of the
// day-before or arrival message. Nothing here charges anybody: a charge is ops' ruling on that evidence, never
// automatic, so a case opens undecided and waits for a person.
//
// A charge costs what the booking was sold to cost a no-show, and the ruling
// records what it kept and gave back; the client may dispute it
// (src/domain/no-shows/no-show-disputes.ts, docs/decisions/0096-a-no-shows-charge-and-its-dispute.md).
//
// The ruling reaches the client: a WhatsApp about it, and their visit's page
// and Payments say it (docs/decisions/0074-hand-offs-and-messages.md); what they say is ./no-show-notes.ts.

import { wasRefused } from "../../policy/message-refusals.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { PlacesReached } from "../../policy/access.ts";
import type { Charge } from "../../policy/moving-a-visit.ts";
import {
  canCloseAsNoShow,
  chargedCredit,
  chargedRefund,
  DISPUTE_WINDOW_DAYS,
  disputeUntil,
  noShowWaitEnds,
  waitStartsAt,
  type NoShowDecision,
  type Waiver,
  type Waits,
} from "../../policy/no-show.ts";
import { auditStatementIfRuled, type AuditEntry } from "../platform/audit.ts";
import { usageEventUpkeep } from "../attribution/usage-events.ts";
import type { Ruled } from "./after-a-ruling.ts";
import type { LatestArrival } from "../visits/check-ins.ts";
import { reachBinding, withinReach } from "../clients/places.ts";
import type { OpsInputs } from "../platform/ops-settings.ts";
import { creditBack, refundOwed, rulingMessage, type RulingClaim } from "./ruling-claims.ts";
import { refundOf, termsInForce, termsOfVisit, visitPayment } from "../visits/visit-changes.ts";
import { NO_VISITS_CONSENT } from "../messages/visit-message-text.ts";
import { minutesBetween } from "../../lib/durations.ts";
import { creditSpentOn } from "../visits/visit-facts.ts";
import { whyNotTold, whyNotToldColumns, type WhyNotTold, type WhyNotToldRow } from "../../lib/asked-not.ts";

/**
 * What became of the WhatsApp ops read the receipt of. A reminder that was never
 * sent is not one that was sent and never arrived, one WhatsApp refused never
 * reached the client (docs/decisions/0276-a-message-whatsapp-refuses.md), and a
 * client who never agreed to WhatsApp about visits was never going to get one.
 */
export const MESSAGE_STATES = ["delivered", "sent", "not_delivered", "not_sent", "no_consent", "none"] as const;
export type MessageState = (typeof MESSAGE_STATES)[number];

/** The three facts, with what ops need to read the first one by. */
interface NoShowCase extends WhyNotTold {
  readonly id: string;
  readonly appointment_id: string;
  /** Whose visit it was; null once they have been erased. */
  readonly person: { readonly id: string; readonly name: string } | null;
  readonly visit_date: string | null;
  readonly technician: string | null;
  /** The phone's time for the arrival, held within bounds (src/policy/phone-clock.ts). */
  readonly checked_in_at: string;
  /** What the phone itself said, before the bounds; null when it said nothing. */
  readonly phone_checked_in_at: string | null;
  /** When the check-in reached us. Far after the phone's time means a phone with no signal, or a clock set back. */
  readonly received_at: string;
  /** The visit's booked window. */
  readonly window_start: string | null;
  readonly window_end: string | null;
  /** How long after the booked start they checked in, in minutes; negative when they were early. */
  readonly minutes_late: number | null;
  /** Null when there was nothing to measure against. */
  readonly distance_m: number | null;
  /** Ops let them check in past the geofence: who, and why; null when their check-in passed on its own. */
  readonly let_in: { readonly by: string; readonly reason: string | null } | null;
  /** The check-in radius in force when they checked in, which the check-in keeps. */
  readonly radius_m: number;
  readonly message_state: MessageState;
  readonly message_delivered_at: string | null;
  readonly wait_ends_at: string;
  /** The case closed before the client's own wait, from the booked start, had run: ops waive it, or give their reason to charge. */
  readonly closed_early: boolean;
  readonly closed_at: string | null;
  /** When the case opened, which is when it started waiting for ops. */
  readonly opened_at: string;
  readonly decision: NoShowDecision;
  readonly decided_at: string | null;
  /** What the technician wrote at the door; null where they wrote nothing. */
  readonly door_note: string | null;
  /** Whether they took a photograph of the door, which GET /api/no-shows/{id}/door-photo serves. */
  readonly door_photo: boolean;
}

interface CaseRow extends WhyNotToldRow {
  id: string;
  appointment_id: string;
  person_id: string | null;
  person_name: string | null;
  checked_in_at: string;
  wait_started_at: string;
  claimed_at: string | null;
  received_at: string;
  distance_m: number | null;
  waived_by: string | null;
  waived_reason: string | null;
  radius_m: number;
  message_id: string | null;
  message_status: string | null;
  message_error: string | null;
  message_delivered_at: string | null;
  wait_ends_at: string;
  closed_at: string | null;
  created_at: string;
  decision: NoShowDecision;
  decided_at: string | null;
  window_start: string | null;
  window_end: string | null;
  technician: string | null;
  door_note: string | null;
  door_photo: number;
}

/** A WhatsApp's row, as far as the no-show evidence reads it. */
interface EvidenceMessage {
  readonly id: string;
  /** queued, sent, skipped or failed; a delivered one is sent, with delivered_at set. */
  readonly state: string;
  readonly last_error: string | null;
  readonly delivered_at: string | null;
}

/** What became of a WhatsApp. Only delivered and sent ones went to the client. */
export function messageStateOf(message: Omit<EvidenceMessage, "id"> | null): MessageState {
  if (message === null) return "none";
  if (message.delivered_at !== null) return "delivered";
  if (message.state === "sent") return "sent";
  if (message.state === "failed" && wasRefused(message.last_error)) return "not_delivered";
  if (message.state === "skipped" && message.last_error === NO_VISITS_CONSENT) return "no_consent";
  return "not_sent";
}

/**
 * The WhatsApp ops read the receipt of, as `?1` names the visit: of the day-before reminder and the arrival notice,
 * one reported delivered, else one sent, else the latest, so an arrival notice that never went cannot hide a
 * reminder that did. The technician's card reads the same (src/domain/field/tech-jobs.ts).
 */
const EVIDENCE_MESSAGE = `SELECT id, state, last_error, delivered_at FROM outbound_messages
  WHERE subject_kind = 'appointment' AND subject_id = ?1 AND kind IN ('visit_reminder', 'arrival_notice')
  ORDER BY delivered_at IS NULL, state <> 'sent', created_at DESC, rowid DESC LIMIT 1`;

export function evidenceMessage(db: D1Database, appointmentId: string): Promise<EvidenceMessage | null> {
  return db.prepare(EVIDENCE_MESSAGE).bind(appointmentId).first<EvidenceMessage>();
}

/** The columns a case's WhatsApp is read by: `n.message_id`, and the state, error and receipt of its message. */
export type MessageColumns = Pick<CaseRow, "message_id" | "message_status" | "message_error" | "message_delivered_at">;

/** The WhatsApp a case names, as its row joins it; null where it named none. */
export function caseMessage(row: MessageColumns): Omit<EvidenceMessage, "id"> | null {
  if (row.message_id === null) return null;
  return { state: row.message_status ?? "", last_error: row.message_error, delivered_at: row.message_delivered_at };
}

type Readiness =
  | { readonly kind: "ready"; readonly checkIn: LatestArrival; readonly waitStartsAt: Date; readonly waitEndsAt: Date }
  | { readonly kind: "too_early"; readonly waitEndsAt: Date }
  | { readonly kind: "no_check_in" };

/** Whether the job may close as a no-show now: a check-in, and its wait run out on both clocks. */
export function noShowReadiness(
  checkIn: LatestArrival | null,
  visit: { readonly windowStart: Date; readonly type: VisitType },
  now: Date,
  /** The waits in force, which ops set (ADR 0061). */
  wait: Waits,
): Readiness {
  if (checkIn === null) return { kind: "no_check_in" };
  const waitEndsAt = noShowWaitEnds(checkIn, visit.windowStart, visit.type, wait);
  if (!canCloseAsNoShow({ checkIn, visitStart: visit.windowStart, type: visit.type, now, wait }))
    return { kind: "too_early", waitEndsAt };
  return { kind: "ready", checkIn, waitStartsAt: waitStartsAt(checkIn.at, visit.windowStart), waitEndsAt };
}

/**
 * Opens the case ops rule on, once the close has landed, and records the visit as missed for PostHog. The case is
 * keyed on the check-in, so a replay of the same close lands once. Returns its ID.
 */
export async function openNoShowCase(
  db: D1Database,
  input: { appointmentId: string; checkIn: LatestArrival; waitStartsAt: Date; waitEndsAt: Date; now: Date },
): Promise<string> {
  const message = await evidenceMessage(db, input.appointmentId);
  const at = input.now.toISOString();
  const opened = db
    .prepare(
      `INSERT INTO no_show_cases (id, checkin_id, appointment_id, wait_started_at, wait_ends_at, closed_at,
         message_id, message_delivered_at, decision, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'undecided', ?6)
       ON CONFLICT (checkin_id) DO UPDATE SET
         closed_at = COALESCE(no_show_cases.closed_at, excluded.closed_at),
         message_id = COALESCE(no_show_cases.message_id, excluded.message_id),
         message_delivered_at = COALESCE(no_show_cases.message_delivered_at, excluded.message_delivered_at)`,
    )
    .bind(
      crypto.randomUUID(),
      input.checkIn.id,
      input.appointmentId,
      input.waitStartsAt.toISOString(),
      input.waitEndsAt.toISOString(),
      at,
      message?.id ?? null,
      message?.delivered_at ?? null,
    );
  const whose = "SELECT person_id FROM appointments WHERE id IN (SELECT value FROM json_each(?1))";
  await db.batch([opened, ...usageEventUpkeep(db, whose, JSON.stringify([input.appointmentId]), at)]);
  const stored = await db
    .prepare("SELECT id FROM no_show_cases WHERE checkin_id = ?1")
    .bind(input.checkIn.id)
    .first<{ id: string }>();
  if (stored === null) throw new Error("the no-show case was not written");
  return stored.id;
}

/** Whether a case closed before the same wait, counted from the booked start, would have run out. */
function closedBeforeTheClientsWait(row: CaseRow): boolean {
  if (row.window_start === null || row.closed_at === null) return false;
  const waitMs = Date.parse(row.wait_ends_at) - Date.parse(row.wait_started_at);
  return Date.parse(row.closed_at) < Date.parse(row.window_start) + waitMs;
}

/** The cases in the places reached that ops have still to rule on, oldest first, then the decided ones. */
export async function listNoShowCases(
  db: D1Database,
  decision: NoShowDecision | "all",
  limit: number,
  reached: PlacesReached,
): Promise<NoShowCase[]> {
  // The receipt is read from the message itself as well as from the case, since
  // it can arrive after the case opened.
  const { results } = await db
    .prepare(
      `SELECT n.id, n.appointment_id, pe.id AS person_id, pe.name AS person_name,
         c.at AS checked_in_at, n.wait_started_at, c.claimed_at, c.created_at AS received_at, c.distance_m, c.radius_m,
         c.waived_by, a.checkin_waived_reason AS waived_reason,
         n.message_id, o.state AS message_status, o.last_error AS message_error,
         COALESCE(n.message_delivered_at, o.delivered_at) AS message_delivered_at,
         n.wait_ends_at, n.closed_at, n.created_at, n.decision, n.decided_at,
         ${whyNotToldColumns("pe.id")}, a.window_start, a.window_end, t.name AS technician, n.door_note, n.door_photo_key IS NOT NULL AS door_photo
       FROM no_show_cases n
       JOIN checkins c ON c.id = n.checkin_id
       JOIN appointments a ON a.id = n.appointment_id
       LEFT JOIN people pe ON pe.id = a.person_id AND pe.erased_at IS NULL
       LEFT JOIN outbound_messages o ON o.id = n.message_id
       LEFT JOIN technicians t ON t.id = c.technician_id
       WHERE (?1 = 'all' OR n.decision = ?1) AND ${withinReach("no_show", "n", "?3")}
       ORDER BY n.decision = 'undecided' DESC, n.created_at
       LIMIT ?2`,
    )
    .bind(decision, limit, reachBinding(reached))
    .all<CaseRow>();
  return results.map((row) => ({
    id: row.id,
    appointment_id: row.appointment_id,
    person: row.person_id === null || row.person_name === null ? null : { id: row.person_id, name: row.person_name },
    visit_date: row.window_start === null ? null : indiaDate(new Date(row.window_start)),
    technician: row.technician,
    checked_in_at: row.checked_in_at,
    phone_checked_in_at: row.claimed_at,
    received_at: row.received_at,
    window_start: row.window_start,
    window_end: row.window_end,
    minutes_late: row.window_start === null ? null : minutesBetween(row.window_start, row.checked_in_at),
    distance_m: row.distance_m,
    let_in: row.waived_by === null ? null : { by: row.waived_by, reason: row.waived_reason },
    radius_m: row.radius_m,
    message_state: messageStateOf(caseMessage(row)),
    ...whyNotTold(row),
    message_delivered_at: row.message_delivered_at,
    wait_ends_at: row.wait_ends_at,
    closed_early: closedBeforeTheClientsWait(row),
    closed_at: row.closed_at,
    opened_at: row.created_at,
    decision: row.decision,
    decided_at: row.decided_at,
    door_note: row.door_note,
    door_photo: row.door_photo === 1,
  }));
}

/** Where a case's photograph of the door is kept, and whose visit it was; null for a case not reached, or with none. */
export async function doorPhotoOf(
  db: D1Database,
  caseId: string,
  reached: PlacesReached,
): Promise<{ readonly key: string; readonly personId: string | null } | null> {
  const row = await db
    .prepare(
      `SELECT n.door_photo_key AS key, a.person_id FROM no_show_cases n JOIN appointments a ON a.id = n.appointment_id
       WHERE n.id = ?1 AND n.door_photo_key IS NOT NULL AND ${withinReach("no_show", "n", "?2")}`,
    )
    .bind(caseId, reachBinding(reached))
    .first<{ key: string; person_id: string | null }>();
  return row === null ? null : { key: row.key, personId: row.person_id };
}

/** The terms in force, which a visit no hold sold is charged under. */
type TermsInputs = Pick<OpsInputs, "changeNoticeHours" | "lateChangeCharges" | "noShowCharges">;

interface OpenCase {
  appointment_id: string;
  person_id: string | null;
  type: VisitType | null;
  window_start: string | null;
  paid_with_credit: number;
}

/** What charging a no-show costs the client (src/policy/no-show.ts). */
interface NoShowCharge {
  readonly charge: Charge;
  /** In paise, of the visit's payment: what the charge keeps, and what it gives back. */
  readonly kept: number;
  readonly refund: number;
  /** Whether the credit the visit was paid with comes back, as it does where the charge is nothing. */
  readonly creditBack: boolean;
}

/**
 * What charging this visit costs: the no-show charge its booking was sold under, kept on its hold, or for a visit no
 * hold sold the one in force (docs/decisions/0088-every-policy-in-the-console.md). A visit of no kind we sell
 * keeps what it took, as every charge did before a charge was priced.
 */
async function chargeOf(db: D1Database, visit: OpenCase, inForce: TermsInputs): Promise<NoShowCharge> {
  const paid = (await visitPayment(db, visit.appointment_id))?.paid ?? 0;
  if (visit.type === null || visit.window_start === null) {
    return { charge: "visit", kept: paid, refund: 0, creditBack: false };
  }
  const { terms, lateFee } = await termsOfVisit(
    db,
    { id: visit.appointment_id, type: visit.type, start: new Date(visit.window_start) },
    termsInForce(inForce, visit.type),
  );
  const refund = refundOf(chargedRefund(visit.type, terms.noShowCharge), paid, lateFee);
  return {
    charge: terms.noShowCharge,
    kept: paid - refund,
    refund,
    creditBack: chargedCredit(terms.noShowCharge) === "restored",
  };
}

/** The case's visit while the case is still undecided; null once it is ruled on, or for no such case. */
async function undecidedCase(db: D1Database, caseId: string): Promise<OpenCase | null> {
  return db
    .prepare(
      `SELECT n.appointment_id, p.id AS person_id, a.type, a.window_start,
         ${creditSpentOn("n.appointment_id")} AS paid_with_credit
       FROM no_show_cases n JOIN appointments a ON a.id = n.appointment_id
       LEFT JOIN people p ON p.id = a.person_id AND p.erased_at IS NULL
       WHERE n.id = ?1 AND n.decision = 'undecided'`,
    )
    .bind(caseId)
    .first<OpenCase>();
}

/** What charging an undecided case would do, for ops to read before they charge. */
interface ChargePreview {
  /** In paise: what was paid for the visit, and what the charge keeps of it. The rest is refunded. */
  readonly paid: number;
  readonly kept: number;
  /** Whether the charge keeps the credit the visit was paid with. */
  readonly credit_kept: boolean;
}

/** What charging the case would keep and give back, worked out as charging it does; null once it is ruled on. */
export async function chargePreview(db: D1Database, caseId: string, terms: TermsInputs): Promise<ChargePreview | null> {
  const open = await undecidedCase(db, caseId);
  if (open === null) return null;
  const charged = await chargeOf(db, open, terms);
  return {
    paid: charged.kept + charged.refund,
    kept: charged.kept,
    credit_kept: open.paid_with_credit === 1 && !charged.creditBack,
  };
}

/** What a waiver gives back, as ops set it: the payment, all of it, and the credit. */
async function waiverOf(db: D1Database, appointmentId: string, waiver: Waiver) {
  const refund = waiver.payment === "refunded" ? ((await visitPayment(db, appointmentId))?.paid ?? 0) : 0;
  return { refund, creditBack: waiver.credit === "returned" };
}

/**
 * Ops charge or waive the visit, with their reason. Ruled once: a second ruling on the same case changes nothing,
 * and writes nothing beside it (src/domain/no-shows/ruling-claims.ts). In the one batch: the ruling, with what a charge
 * cost or a waiver gave back; its audit entry; the client's message about it; and the credit the visit used, where
 * the ruling returns it. The reason stays with the ruling and reaches no message. What goes back of the payment is
 * refunded after the batch, and nothing is read between the two: a read that failed there would leave a committed
 * refund unsent, and nobody told.
 */
export async function decideNoShow(
  db: D1Database,
  input: {
    caseId: string;
    decision: Exclude<NoShowDecision, "undecided">;
    reason: string | null;
    actor: string;
    audit: AuditEntry;
    now: Date;
    /** What a waiver gives back of the payment and the credit, as ops set it (src/policy/no-show.ts). */
    waiver: Waiver;
    terms: TermsInputs;
    /** Days the client may dispute a charge, as ops set them; the charge keeps its own deadline. */
    disputeWindowDays?: number;
  },
): Promise<Ruled | null> {
  const open = await undecidedCase(db, input.caseId);
  if (open === null) return null;
  const at = input.now.toISOString();
  const ruled: RulingClaim = { table: "no_show_cases", id: input.caseId, rulingId: crypto.randomUUID() };
  const charged = input.decision === "charged" ? await chargeOf(db, open, input.terms) : null;
  const waiver = input.decision === "waived" ? input.waiver : null;
  const givenBack = charged ?? (await waiverOf(db, open.appointment_id, input.waiver));
  const owed =
    givenBack.refund > 0
      ? refundOwed(
          db,
          { appointmentId: open.appointment_id, why: input.decision, amount: givenBack.refund, now: input.now },
          ruled,
        )
      : null;
  const told = { appointmentId: open.appointment_id, now: input.now, refundOwed: owed !== null };
  const message =
    open.person_id === null
      ? null
      : rulingMessage(db, { ...told, personId: open.person_id, kind: "no_show_decided" }, ruled);
  const [ruling] = await db.batch([
    db
      .prepare(
        `UPDATE no_show_cases SET decision = ?2, decided_by = ?3, decided_at = ?4, decision_reason = ?5,
           waiver_payment = ?6, waiver_credit = ?7, charge = ?8, kept_amount = ?9, refund_amount = ?10, ruling_id = ?11,
           dispute_until = ?12
         WHERE id = ?1 AND decision = 'undecided'`,
      )
      .bind(
        input.caseId,
        input.decision,
        input.actor,
        at,
        input.reason,
        waiver?.payment ?? null,
        waiver?.credit ?? null,
        charged?.charge ?? null,
        charged?.kept ?? null,
        charged?.refund ?? null,
        ruled.rulingId,
        charged === null ? null : disputeUntil(input.now, input.disputeWindowDays ?? DISPUTE_WINDOW_DAYS).toISOString(),
      ),
    auditStatementIfRuled(db, input.audit, input.now, ruled),
    ...(message === null ? [] : [message.statement]),
    ...(givenBack.creditBack ? [creditBack(db, open.appointment_id, input.now, ruled)] : []),
    ...(owed === null ? [] : [owed.statement]),
  ]);
  // Another member of staff ruled first: their ruling stands, and nothing of this one was written.
  if (ruling?.meta.changes !== 1) return null;
  const visit = { appointmentId: open.appointment_id, personId: open.person_id, why: input.decision };
  return {
    messageId: message?.id ?? null,
    refund: owed === null ? null : { ...visit, id: owed.id, amount: givenBack.refund },
    creditGivenBack: givenBack.creditBack && open.paid_with_credit === 1 ? visit : null,
  };
}
