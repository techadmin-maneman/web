// A visit moved on a call (docs/decisions/0476-a-visit-moved-on-a-call.md), by the rules the app moves one by, and only where
// it costs nothing: the one visit to come of whoever the call is with. What they have is looked at again after every write, so
// that a visit is said to be moved only where it is.

import { HOLD_SECONDS } from "../../config/scheduling.ts";
import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { addDays, indiaDate, indiaInstant, indiaTime } from "../../lib/india-time.ts";
import { movesVisits } from "../../policy/call-kinds.ts";
import { planStartsIn } from "../../policy/one-visit.ts";
import { windowAt } from "../../policy/slot-times.ts";
import { paidNotBooked } from "../booking/hold-stages.ts";
import { holdSlot } from "../booking/hold-slot.ts";
import { movedLater } from "../booking/move-order.ts";
import { fittingOf } from "../booking/occupancy.ts";
import { loadSlotSchedule } from "../booking/slot-times.ts";
import { isServed, takesNewClients } from "../clients/service-area.ts";
import { stockFitsFrom } from "../inventory/stock-gap.ts";
import { agreedOnCall, type Messages, refusedBeforeKnown, hearsOfTheVisit } from "../messages/said-on-a-call.ts";
import { type OpsInputs, readOpsInputs } from "../platform/ops-settings.ts";
import { bookableDays } from "../visits/next-visit.ts";
import { todayStartsOf, visitBegun } from "../visits/visit-begun.ts";
import { type ChangeTerms, changeableVisit, changeTerms, termsInForce } from "../visits/visit-changes.ts";
import { type Booking, keepNo } from "./booking-on-a-call.ts";
import {
  type Asked,
  CARE,
  freeTimes,
  isOnRecord,
  notThen,
  type Offer,
  offered,
  placeOf,
  said,
  type TimeSaid,
  type TimesAnswer,
} from "./demo-on-a-call.ts";

export type MoveAnswer =
  | { readonly answer: "times" | "not_free"; readonly times: TimeSaid[]; readonly visit?: TimeSaid }
  | Exclude<TimesAnswer, { readonly answer: "times" | "not_free" }>
  | { readonly answer: "moved"; readonly visit: TimeSaid; readonly messages: Messages }
  | { readonly answer: "late"; readonly visit: TimeSaid }
  | { readonly answer: "no_visit" };

const NO_VISIT = { answer: "no_visit" } as const;

export interface MovingAsked extends Asked {
  /** Whether clients move this kind of visit themselves in the app. */
  readonly servesItself: (kind: VisitType, oneVisit: boolean) => boolean;
}

export interface MoveAsked {
  /** Null for one not given, or that could not be read. */
  readonly day: string | null;
  readonly time: string | null;
  readonly messages: Messages | null;
}

export type Moving = MovingAsked &
  Pick<Booking, "requestId" | "drives" | "bookHold" | "clearing" | "messagesKnown"> & {
    /** Told which visit it is and the start it is to leave, as soon as that is known, for an answer that cannot wait. */
    readonly visitKnown: (visit: { readonly id: string; readonly start: string }) => void;
  };

interface Theirs {
  readonly id: string | null;
  readonly start: string;
  readonly fixed: number;
  /** Where a move of it that waits to be booked puts it. */
  readonly waiting: string | null;
  /** Its confirmation's state, where a move of this call's put it where it is; "" for none. */
  readonly by_call: string | null;
  /** Moved since this was asked for, by ops or by a move asked for later. */
  readonly moved_since: number;
}

/**
 * Their visits ?1 to come from today, which began at ?2, on, and any being booked now, with what decides whether one may be
 * moved at ?3 on the call ?4, in one statement. `fixed` is one begun, gone by, or with no technician yet: ops' to move.
 */
const THEIRS = `SELECT a.id, a.window_start AS start,
    (${visitBegun("a")} OR a.window_start <= ?3 OR a.technician_id IS NULL) AS fixed,
    (SELECT h.starts_at FROM slot_holds h WHERE h.moves_appointment_id = a.id AND ${paidNotBooked("h")} LIMIT 1) AS waiting,
    (SELECT COALESCE((SELECT m.state FROM outbound_messages m WHERE m.subject_id = a.id
         AND m.kind = 'reschedule_confirmation' AND m.created_at = v.created_at), '')
       FROM slot_holds h JOIN visit_changes v ON v.hold_id = h.id
      WHERE h.appointment_id = a.id AND h.moves_appointment_id = a.id AND h.call_id = ?4 AND h.starts_at = a.window_start
      ORDER BY h.confirmed_at DESC LIMIT 1) AS by_call,
    (${movedLater("?3")} OR EXISTS (SELECT 1 FROM dispatch_moves d WHERE d.appointment_id = a.id AND d.created_at >= ?3
       AND d.actor <> 'allotment')) AS moved_since
  FROM appointments a WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.window_start >= ?2
    AND ${statusIn("a.status", VISIT_LIVE)}
  UNION ALL SELECT NULL, h.starts_at, 1, NULL, NULL, 0 FROM slot_holds h
   WHERE h.person_id = ?1 AND h.moves_appointment_id IS NULL AND ${paidNotBooked("h")}`;

/** The one visit that may be moved free, and what it is moved under. */
interface ToMove {
  readonly terms: ChangeTerms;
  readonly offer: Offer;
  readonly inputs: OpsInputs;
}
type Standing = { readonly toMove: ToMove } | { readonly has: MoveAnswer };

const timeOf = (start: Date, now: Date): TimeSaid => said(indiaDate(start), indiaTime(start), now);

/** What they are told of a move of this call's: whether its message can go, their yes kept first. */
async function moved(asked: Moving, personId: string, to: TimeSaid, messages: Messages | null): Promise<MoveAnswer> {
  const { db, now, call, requestId } = asked;
  if (messages === "yes") await db.batch(agreedOnCall(db, { callId: call.id, personId, requestId, now }));
  const [theirs] = await visitsOf(asked, personId);
  const canGo = theirs?.by_call !== "skipped" && (await hearsOfTheVisit(db, personId));
  return { answer: "moved", visit: to, messages: canGo ? "yes" : "no" };
}

const visitsOf = async ({ db, now, call }: Asked, personId: string): Promise<Theirs[]> =>
  (await db.prepare(THEIRS).bind(personId, todayStartsOf(now), now.toISOString(), call.id).all<Theirs>()).results;

/** What stands of their visits before what moving costs is asked: `moved` where a move of this call's put it at `to`. */
async function visitToMove(
  asked: Asked,
  personId: string,
  to: string | null,
): Promise<{ readonly id: string } | "moved" | MoveAnswer> {
  const [theirs, another] = await visitsOf(asked, personId);
  if (theirs === undefined) return NO_VISIT;
  if (another !== undefined || theirs.id === null || theirs.fixed === 1) return CARE;
  if (theirs.waiting !== null) return theirs.waiting === to ? "moved" : CARE;
  const isThere = theirs.start === to;
  if (isThere && theirs.by_call !== null) return "moved";
  if (isThere || theirs.moved_since === 1)
    return { answer: "has_visit", visit: timeOf(new Date(theirs.start), asked.now) };
  return { id: theirs.id };
}

/** The place, the days and the length the visit is offered at; null where Care move it instead. */
async function offerOf(
  { db, now, servesItself }: MovingAsked,
  { visit }: ChangeTerms,
  inputs: OpsInputs,
): Promise<Offer | null> {
  const { type, tier, oneVisit, minutes, personId, id, technicianId } = visit;
  const pincode = await placeOf(db, personId, null);
  if (pincode === null || technicianId === null || !servesItself(type, oneVisit)) return null;
  const isDemo = type === "consultation" || oneVisit;
  if (!(await (isDemo ? takesNewClients(db, pincode, now) : isServed(db, pincode)))) return null;
  const days = { db, personId, type: isDemo ? "consultation" : type, now, days: inputs.nextVisitDays } as const;
  const { opens, last } = await bookableDays(days);
  const today = indiaDate(now);
  const fits = type === "replacement" ? await stockFitsFrom(db, { personId, product: tier, today }) : null;
  // The app may offer today; a call offers from tomorrow, as it does for a demo.
  const [first = opens] = [opens, addDays(today, 1), ...(fits === null ? [] : [fits])].sort().reverse();
  return {
    ...{ pincode, last, opens: first },
    ...{ visit: { type, minutes, fitting: fittingOf(type, tier) }, moving: { visitId: id, technicianId } },
    isOffered: (day, time, window) =>
      indiaInstant(day, time).getTime() !== visit.start.getTime() && (!oneVisit || planStartsIn("one_visit", window)),
  };
}

/** The visit that may be moved now, free, or what is said instead. `to` is the start asked for. */
async function standing(
  asked: MovingAsked,
  personId: string,
  to: string | null,
  told: (to: string) => Promise<MoveAnswer>,
): Promise<Standing> {
  const { db, now } = asked;
  const found = await visitToMove(asked, personId, to);
  if (found === "moved") return { has: to === null ? CARE : await told(to) };
  if ("answer" in found) return { has: found };
  const visit = await changeableVisit(db, personId, found, now);
  if (visit === null) return { has: CARE };
  const inputs = await readOpsInputs(db, now);
  const terms = await changeTerms({ db, visit, now, inForce: termsInForce(inputs, visit.type) });
  const offer = await offerOf(asked, terms, inputs);
  if (offer === null) return { has: CARE };
  const { cost, price } = terms.move;
  const isFree = cost === "free" || (cost === "late_fee" && price?.amount === 0);
  return isFree ? { toMove: { terms, offer, inputs } } : { has: { answer: "late", visit: timeOf(visit.start, now) } };
}

/** The free times to move their visit to, of the day they ask for or the next there are, with the visit as it stands. */
export async function timesToMove(asked: MovingAsked, day: string | null): Promise<MoveAnswer> {
  const { call, now } = asked;
  if (call.personId === null) return NO_VISIT;
  const stands = await standing(asked, call.personId, null, () => Promise.resolve(CARE));
  if ("has" in stands) return stands.has;
  const { offer, terms } = stands.toMove;
  const visit = timeOf(terms.visit.start, now);
  const answer = offered(await freeTimes(asked, offer, day), day, now);
  return answer.answer === "no_times" ? answer : { ...answer, visit };
}

/** Holds the time for the visit and moves it, where the time is one we would offer; whatever comes of it is looked at after. */
async function held(asked: Moving, to: ToMove, at: { day: string; time: string }, messages: Messages | null) {
  const { db, now, call, requestId, drives, bookHold, clearing, messagesKnown } = asked;
  const { visit, move, lateFee, sold } = to.terms;
  const { offer, inputs } = to;
  if (at.day < offer.opens || at.day > offer.last || offer.moving === undefined) return;
  const window = windowAt(at.time, (await loadSlotSchedule(db)).on(at.day));
  if (!offer.isOffered(at.day, at.time, window)) return;
  const { personId, type, tier, minutes, oneVisit } = visit;
  const words = { callId: call.id, personId, requestId, now };
  const input = {
    ...{ personId, date: at.day, window, startsAt: indiaInstant(at.day, at.time), pincode: offer.pincode, oneVisit },
    ...{ service: { type, tier, minutes }, price: move.price ?? { amount: 0, amount_ex_gst: 0, gst_percent: 0 } },
    ...{ lateFee, terms: sold, from: "ops" as const, callId: call.id },
    moves: { visit: offer.moving, kind: "move" as const, from: visit.start },
    alongside: (messages === "yes" ? agreedOnCall : refusedBeforeKnown)(db, words),
  };
  const [holdSeconds, graceSeconds] = [HOLD_SECONDS, inputs.paymentHold.grace * 60];
  await clearing(personId, async () => {
    const hold = await holdSlot({ db, input, now, holdSeconds, graceSeconds, drives });
    if (hold === null) return;
    const agrees = hearsOfTheVisit(db, personId).then((yes) => {
      messagesKnown(yes ? "yes" : "no");
    });
    await Promise.all([bookHold(hold.id), agrees]);
  });
}

/** Moves their one visit to the time asked for, or says what stands in the way. */
export async function moveOnCall(asked: Moving, { day, time, messages }: MoveAsked): Promise<MoveAnswer> {
  const { db, call, now, messagesKnown } = asked;
  if (!movesVisits(call.books)) return CARE;
  await keepNo(asked, messages);
  const { personId } = call;
  if (personId === null) return NO_VISIT;
  if (messages !== "no" && (await hearsOfTheVisit(db, personId))) messagesKnown("yes");
  const to = day && time ? indiaInstant(day, time).toISOString() : null;
  const told = (at: string) => moved(asked, personId, timeOf(new Date(at), now), messages);
  const before = await standing(asked, personId, to, told);
  if ("has" in before) return before.has;
  const { id, start } = before.toMove.terms.visit;
  asked.visitKnown({ id, start: start.toISOString() });
  if (day && time) await held(asked, before.toMove, { day, time }, messages);
  if (!(await isOnRecord(db, personId))) return CARE;
  const after = await standing(asked, personId, to, told);
  if ("has" in after) return after.has;
  const { terms, offer } = after.toMove;
  if (terms.visit.start.getTime() !== before.toMove.terms.visit.start.getTime())
    return { answer: "has_visit", visit: timeOf(terms.visit.start, now) };
  const others = await notThen(asked, offer, { ...(day && { day }), ...(time && { time }) });
  return others.answer === "no_times" ? others : { ...others, visit: timeOf(terms.visit.start, now) };
}
