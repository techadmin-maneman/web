// The next visit the app offers a client, and the WhatsApp reminder of it (src/policy/next-visit.ts;
// docs/decisions/0086-the-next-visit-is-offered.md).
//
// What the app offers, in the booking sheet it opens pre-filled: once the consultation is done, the first fit, from
// the lead time ops set and in the consultation's window; once a first fit, a service or a replacement
// is done, the next service on its due day and in the last visit's window, or the replacement on the piece's own due
// day where the piece in wear falls due first. A visit whose due day has passed is offered for tomorrow, and the app
// says the day it was due. Nothing is offered while a visit is booked, or paid for and still to be booked, nor the next
// service of a client's own patch while ops' payment link for one is open (docs/decisions/0406-service-your-own-patch.md).
//
// The reminder: one WhatsApp a last visit, from `reminder_before_due` days before its next service falls due, while
// nothing is booked and no such link is open; one whose day passed unsent goes until the client becomes an At-risk
// client task. The cron's pass writes it from the evening's reminder hour; the messaging consumer sends it only with the
// client's consent to WhatsApp about their visits, and only while that still stands, checking both as it sends
// (src/queues/messaging.ts), as the visit messages do.

import { shortDate } from "@maneman/web-kit/dates";
import type { BookingWindow } from "../../config/scheduling.ts";
import { VISIT_TYPE_NAMES, type VisitType } from "../../config/visit-types.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import {
  firstFitDue,
  firstFitOpens,
  lastBookableDay,
  nextVisitAfter,
  nextVisitType,
  offeredDay,
  offeredWindow,
  remindedIfDoneBetween,
  remindedIfDueBetween,
  replacedAs,
  replacementOpens,
  serviceDue,
  type NextVisitDays,
  type NextVisitType,
} from "../../policy/next-visit.ts";
import { DAY_BEFORE_REMINDER_HOUR } from "../../policy/job-visibility.ts";
import { countsOnce, WORN_DUE_ON } from "../booking/availability.ts";
import { loadSlotSchedule } from "../booking/slot-times.ts";
import { consentGiven } from "../privacy/consents.ts";
import { serviceToOffer } from "../booking/services.ts";
import { FITTED, theirsDueOnSql } from "../clients/fitted.ts";
import { recommendedProduct } from "../clients/hair-profiles.ts";
import { clientPackage } from "../clients/client-package.ts";
import { cadenceRange, everyDaysSql } from "../booking/packages.ts";
import { NO_VISITS_CONSENT, type Composed } from "../messages/visit-message-text.ts";
import { heldOnLink, paidNotBooked } from "../booking/hold-stages.ts";
import { statusIn, statusNotIn, VISIT_CALLED_OFF, VISIT_LIVE } from "../../config/statuses.ts";
import { queueMessage } from "../messages/queued-messages.ts";
import { reminderHourCame, type ReminderHours } from "../cities/city-rules.ts";

/** A visit a next service follows: a first fit, a service or a replacement, done. Migration 0048 indexes these. */
const DONE = "a.status = 'completed' AND a.type IN ('first_fit', 'service', 'replacement') AND a.deleted_at IS NULL";

/** A visit of the client's still to happen, or one paid for and still to be booked (ADR 0068). */
const BOOKED = `(EXISTS (SELECT 1 FROM appointments b WHERE b.person_id = ?1 AND b.deleted_at IS NULL
      AND ${statusIn("b.status", VISIT_LIVE)})
    OR EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = ?1 AND ${paidNotBooked("h")}))`;

/** How many reminders a cron pass writes, well inside its 50 outside calls. */
const REMINDERS_PER_PASS = 20;

/** What the app offers the client next, pre-filled in the booking sheet. */
export interface NextOffer {
  readonly type: NextVisitType;
  /**
   * The service of its kind it is offered as: the one the client's last visit of the kind was, while that is offered,
   * else the kind's first in the console's order (serviceToOffer, docs/decisions/0085-services-ops-can-edit.md). Null
   * while the kind offers none, as a first fit does before ops offer a hair system.
   */
  readonly tier: string | null;
  /**
   * India's day it fell or falls due: a service's from the last visit and the cadence, a replacement's the piece's own,
   * a first fit's from the consultation and the lead time.
   */
  readonly due_on: string;
  /** India's day it is offered on: the day it falls due, or tomorrow once that has passed. */
  readonly date: string;
  /** The window it is offered in, where a visit of its kind can start in it; null for none. */
  readonly window: BookingWindow | null;
}

/** What a client's next visit turns on, read in one statement. */
interface NextVisitFacts {
  /** A visit is booked, or paid for and still to be booked. */
  readonly booked: boolean;
  readonly offer: NextOffer | null;
  /** The offer is our first fit in the place of another brand's hair patch falling due, to one never consulted. */
  readonly renews: boolean;
}

/** A service of the client's own patch waiting on ops' payment link, which they book no second one beside (bookableTypes). */
const ownPatchOnLink = (hold: string, now: string): string =>
  `${hold}.type = 'service' AND ${countsOnce(hold)} AND ${heldOnLink(hold, now)}`;

const FACTS = `SELECT
  (SELECT a.window_start FROM appointments a WHERE a.person_id = ?1 AND ${DONE}
    ORDER BY a.window_start DESC LIMIT 1) AS last_start,
  (SELECT a.window_start FROM appointments a WHERE a.person_id = ?1 AND a.status = 'completed'
     AND a.type = 'consultation' AND a.deleted_at IS NULL ORDER BY a.window_start DESC LIMIT 1) AS consulted_start,
  ${BOOKED} AS booked,
  EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = ?1 AND ${ownPatchOnLink("h", "?2")}) AS own_patch_on_link,
  ${FITTED} AS fitted,
  (SELECT MIN(replacement_due_at) FROM pieces WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL
     AND replaced_at IS NULL AND replacement_due_at IS NOT NULL) AS piece_due,
  ${theirsDueOnSql("?1")} AS theirs_due,
  ${everyDaysSql("(SELECT package FROM people WHERE id = ?1)", "(SELECT service_every_days FROM people WHERE id = ?1)")} AS every`;

interface FactsRow {
  last_start: string | null;
  consulted_start: string | null;
  booked: number;
  own_patch_on_link: number;
  fitted: number;
  piece_due: string | null;
  theirs_due: string | null;
  /** Days from a visit to the service visit after it, by the client's package. */
  every: number;
}

/**
 * Whether the client has a visit booked, and what the app offers them next: the next service (or the replacement
 * where the piece falls due first) once they are fitted or their own hair patch is serviced, the first fit once their
 * consultation is done, or nothing while a visit is booked.
 */
export async function nextVisitFacts(
  db: D1Database,
  personId: string,
  now: Date,
  days: NextVisitDays,
): Promise<NextVisitFacts> {
  // The hair system a consultation recommended, which a first fit is offered as while it is offered; read beside the
  // facts, so it costs no trip of its own.
  const [row, recommended] = await Promise.all([
    db.prepare(FACTS).bind(personId, now.toISOString()).first<FactsRow>(),
    recommendedProduct(db, personId),
  ]);
  if (row === null) return { booked: false, offer: null, renews: false };
  const booked = row.booked === 1;
  if (booked) return { booked, offer: null, renews: false };
  const tomorrow = addDays(indiaDate(now), 1);
  const fitted = row.fitted === 1;
  // A service of their own patch is followed by another, or by the first fit after a consultation since.
  if (row.last_start !== null && (fitted || row.consulted_start === null || row.consulted_start < row.last_start)) {
    if (!fitted && row.own_patch_on_link === 1) return { booked, offer: null, renews: false };
    const last = new Date(row.last_start);
    const next = nextVisitAfter(indiaDate(last), row.piece_due ?? row.theirs_due, tomorrow, row.every);
    const type = fitted ? next.type : replacedAs(next.type);
    const [tier, schedule] = await Promise.all([
      clientPackage(db, personId).then((onPackage) =>
        serviceToOffer(db, personId, {
          kind: type,
          on: next.offeredOn,
          preferred: type === "first_fit" ? recommended : onPackage,
          fitted,
        }),
      ),
      loadSlotSchedule(db),
    ]);
    return {
      booked,
      offer: {
        type,
        tier,
        due_on: next.dueOn,
        date: next.offeredOn,
        window: offeredWindow(type, schedule.at(last).window),
      },
      renews: type === "first_fit" && row.consulted_start === null,
    };
  }
  if (row.consulted_start === null) return { booked, offer: null, renews: false };
  const consulted = new Date(row.consulted_start);
  const due = firstFitDue(indiaDate(consulted), days);
  const date = offeredDay(due, tomorrow);
  const [tier, schedule] = await Promise.all([
    serviceToOffer(db, personId, { kind: "first_fit", on: date, preferred: recommended }),
    loadSlotSchedule(db),
  ]);
  return {
    booked,
    offer: {
      type: "first_fit",
      tier,
      due_on: due,
      date,
      window: offeredWindow("first_fit", schedule.at(consulted).window),
    },
    renews: false,
  };
}

/**
 * The first day the client may book a first fit on: their consultation's day and the lead time ops set, and never
 * before tomorrow (open point 70). For one never consulted, from the month the hair patch of theirs we service falls
 * due; tomorrow where none does in reach, as they are offered no first fit.
 */
async function firstFitOpensFor(
  db: D1Database,
  personId: string,
  tomorrow: string,
  days: NextVisitDays,
): Promise<string> {
  const row = await db
    .prepare(
      `SELECT (SELECT window_start FROM appointments WHERE person_id = ?1 AND status = 'completed'
           AND type = 'consultation' AND deleted_at IS NULL ORDER BY window_start DESC LIMIT 1) AS consulted,
         ${theirsDueOnSql("?1")} AS theirs_due`,
    )
    .bind(personId)
    .first<{ consulted: string | null; theirs_due: string | null }>();
  if (typeof row?.consulted !== "string")
    return offeredDay(replacementOpens(row?.theirs_due ?? null, tomorrow, days) ?? tomorrow, tomorrow);
  return firstFitOpens(indiaDate(new Date(row.consulted)), tomorrow, days);
}

/**
 * The first day the client may book their replacement on: the first day of the month their hair system falls due
 * (replacementOpens). Today where none falls due in reach, which bookableTypes then refuses anyway.
 */
async function replacementOpensFor(
  db: D1Database,
  personId: string,
  tomorrow: string,
  days: NextVisitDays,
): Promise<string> {
  const row = await db.prepare(`SELECT (${WORN_DUE_ON}) AS due_on`).bind(personId).first<{ due_on: string | null }>();
  return replacementOpens(row?.due_on ?? null, tomorrow, days) ?? addDays(tomorrow, -1);
}

/** The first day a visit of this type may be booked on, by its kind's rule. */
function opensFor(db: D1Database, personId: string, type: VisitType, at: { tomorrow: string; days: NextVisitDays }) {
  if (type === "first_fit") return firstFitOpensFor(db, personId, at.tomorrow, at.days);
  if (type === "replacement") return replacementOpensFor(db, personId, at.tomorrow, at.days);
  return Promise.resolve(addDays(at.tomorrow, -1));
}

/**
 * The days a visit of this type may be booked on in the app, for this client: from today, a first fit from tomorrow
 * or the lead time ops set after the consultation, and a replacement from the month its hair system falls due, to the
 * horizon ops set (docs/decisions/0427-book-from-today.md). Today's starts are those Booking for today allows, from
 * the lead time (src/domain/booking/start-offers.ts).
 */
export async function bookableDays({
  db,
  personId,
  type,
  now,
  days,
}: {
  db: D1Database;
  personId: string;
  type: VisitType;
  now: Date;
  days: NextVisitDays;
}): Promise<{ readonly opens: string; readonly last: string }> {
  const tomorrow = addDays(indiaDate(now), 1);
  const opens = await opensFor(db, personId, type, { tomorrow, days });
  return { opens, last: lastBookableDay(tomorrow, days) };
}

/**
 * Something booked since the done visit `a`: a later visit that is not cancelled, any visit still to happen, one paid
 * for and still to be booked, or, after a service of their own patch, the next one's payment link open at `now`.
 */
const bookedSince = (
  now: string,
): string => `(EXISTS (SELECT 1 FROM appointments later WHERE later.person_id = a.person_id
      AND later.deleted_at IS NULL AND (${statusIn("later.status", VISIT_LIVE)}
        OR (later.window_start > a.window_start AND ${statusNotIn("later.status", VISIT_CALLED_OFF)})))
    OR EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = a.person_id
      AND (${paidNotBooked("h")} OR (${countsOnce("a")} AND a.type = 'service' AND ${ownPatchOnLink("h", now)}))))`;

/**
 * Writes the next service's reminder for each client it is due to, once a last visit, from the reminder hour in
 * India that the day-before reminders go from. Returns the messages' IDs, for the queue; the consumer decides at
 * sending whether each goes.
 */
export async function queueNextServiceReminders(
  db: D1Database,
  now: Date,
  days: NextVisitDays,
  hour: ReminderHours = DAY_BEFORE_REMINDER_HOUR,
): Promise<string[]> {
  const came = reminderHourCame("a.service_city", 7, hour, now);
  if (came === null) return [];
  const today = indiaDate(now);
  const { from, to } = remindedIfDoneBetween(today, days, await cadenceRange(db));
  if (to < from) return [];
  const due = remindedIfDueBetween(today, days);
  // The visits done in the widest range any package's cadence reads, each then held to its own client's due day.
  const { results } = await db
    .prepare(
      `SELECT a.id, a.person_id FROM appointments a JOIN people p ON p.id = a.person_id
       WHERE ${DONE} AND a.window_start >= ?1 AND a.window_start < ?2 AND p.erased_at IS NULL AND NOT ${bookedSince("?6")}
         AND date(a.window_start, '+330 minutes', '+' || ${everyDaysSql("p.package", "p.service_every_days")} || ' days') BETWEEN ?4 AND ?5
         AND NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = a.id AND m.kind = 'next_service_reminder')
         AND ${came.sql}
       ORDER BY a.window_start LIMIT ?3`,
    )
    .bind(
      indiaInstant(from, "00:00").toISOString(),
      indiaInstant(addDays(to, 1), "00:00").toISOString(),
      REMINDERS_PER_PASS,
      due.from,
      due.to,
      now.toISOString(),
      ...came.values,
    )
    .all<{ id: string; person_id: string }>();
  const at = now.toISOString();
  const messages = results.map((visit) => ({
    id: crypto.randomUUID(),
    personId: visit.person_id,
    visitId: visit.id,
  }));
  if (messages.length > 0) {
    await db.batch(
      messages.map((message) =>
        queueMessage(db, {
          id: message.id,
          personId: message.personId,
          kind: "next_service_reminder",
          subject: { kind: "appointment", id: message.visitId },
          at,
        }),
      ),
    );
  }
  return messages.map((message) => message.id);
}

/**
 * What the reminder says, as things stand when it is sent: the next visit and the day it falls due. Not sent without
 * the client's consent to WhatsApp about their visits, or once a visit is booked.
 */
export async function composeNextServiceReminder(
  db: D1Database,
  visitId: string,
  personId: string,
  now: Date,
): Promise<Composed> {
  if (!(await consentGiven(db, personId, "whatsapp_visits"))) return { skip: NO_VISITS_CONSENT };
  const row = await db
    .prepare(
      `SELECT a.window_start, p.name,
         (SELECT MIN(replacement_due_at) FROM pieces WHERE person_id = ?1 AND deleted_at IS NULL AND failed_at IS NULL
            AND replaced_at IS NULL AND replacement_due_at IS NOT NULL) AS piece_due,
         ${theirsDueOnSql("?1")} AS theirs_due, ${bookedSince("?3")} AS booked, ${everyDaysSql("p.package", "p.service_every_days")} AS every
       FROM appointments a JOIN people p ON p.id = a.person_id
       WHERE a.id = ?2 AND a.person_id = ?1 AND ${DONE}`,
    )
    .bind(personId, visitId, now.toISOString())
    .first<{
      window_start: string;
      name: string;
      booked: number;
      every: number;
      piece_due: string | null;
      theirs_due: string | null;
    }>();
  if (row === null) return { skip: "no such visit" };
  if (row.booked === 1) return { skip: "a visit is booked" };
  const due = serviceDue(indiaDate(new Date(row.window_start)), row.every);
  // Said as a replacement whoever supplied the one worn, as Home says it, though theirs is replaced by a first fit.
  const type = nextVisitType(due, row.piece_due ?? row.theirs_due);
  // A reminder whose window passed unsent, an outage or consent given since, goes once the day is past, and says so.
  return {
    template: due < indiaDate(now) ? "next_visit_overdue_v1" : "next_visit_due_v1",
    params: [firstNameOf(row.name), VISIT_TYPE_NAMES[type].toLowerCase(), shortDate(due)],
  };
}
