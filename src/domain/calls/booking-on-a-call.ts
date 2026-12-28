// A demo booked on a call (docs/decisions/0474-a-demo-booked-on-a-call.md), by the rules the console books by: once a call,
// for whoever the call is with, and never beside another of theirs. A request asked again finds what the first one booked.

import { ON_CALL_LINE } from "../../config/notices-whatsapp-lines.ts";
import { VISIT_LIVE, statusIn } from "../../config/statuses.ts";
import { indiaInstant } from "../../lib/india-time.ts";
import { personOfNumber } from "../../lib/second-numbers.ts";
import { firstNameIn } from "../../policy/said-names.ts";
import { windowAt } from "../../policy/slot-times.ts";
import { withAttribution } from "../attribution/attribution.ts";
import type { DriveCheck } from "../booking/drive-check.ts";
import { CLIENT_MOVING, paidNotBooked } from "../booking/hold-stages.ts";
import { siteVisit } from "../booking/site-visit.ts";
import { loadSlotSchedule } from "../booking/slot-times.ts";
import { bookableRange, holdForSale, saleFor } from "../booking/visit-booking.ts";
import { nameSaidOnCall } from "../clients/client-names.ts";
import { pincodeTold } from "../clients/people.ts";
import { ASSISTANT, leadByCalling } from "../leads/call-lead.ts";
import { withdrawalStatements } from "../messages/stop-messages.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { consentGiven, recordConsent } from "../privacy/consents.ts";
import {
  type Asked,
  CARE,
  insteadOfOne,
  notThen,
  said,
  servedPlace,
  type TimeSaid,
  type TimesAnswer,
} from "./demo-on-a-call.ts";

/** Whether a WhatsApp about the visit can go. */
export type Messages = "yes" | "no";
export type BookingAnswer =
  | Exclude<TimesAnswer, { readonly answer: "times" }>
  | { readonly answer: "booked"; readonly visit: TimeSaid; readonly messages: Messages }
  | { readonly answer: "need_name" };

const NEED_NAME = { answer: "need_name" } as const;

export interface DemoAsked {
  /** Null for one not given, or that could not be read: no time is ever guessed. */
  readonly day: string | null;
  readonly time: string | null;
  readonly pincode: string | null;
  readonly name: string | null;
  /** Their answer to ON_CALL_LINE; null where they gave none. */
  readonly messages: Messages | null;
}

export interface Booking extends Asked {
  readonly requestId: string;
  readonly drives: DriveCheck | null;
  /** Whether somebody made now under this name is one of our tests. */
  readonly isTest: (name: string) => boolean;
  /** Has the CRM hear of a lead just made. */
  readonly newLead: (leadId: string) => Promise<void>;
  /** Books a hold confirmed, and sends its confirmation; it never throws. */
  readonly bookHold: (holdId: string) => Promise<void>;
  /** Does what may clear tasks of theirs, and records each it cleared. */
  readonly clearing: <T>(personId: string, work: () => Promise<T>) => Promise<T>;
  /** Told whether a WhatsApp can go, as soon as that is known, for an answer that cannot wait. */
  readonly messagesKnown: (messages: Messages) => void;
}

/** What they said of messages about the visit. A no takes back a yes they gave elsewhere; nothing said changes nothing. */
function saidOfMessages({ db, now, requestId }: Booking, personId: string, messages: Messages | null) {
  if (messages === null) return [];
  if (messages === "no") {
    const withdrawal = { personId, purposes: [], source: "on_call", ipHash: null, requestId, now } as const;
    const { consent, audit } = withdrawalStatements(db, withdrawal, "whatsapp_visits");
    return [consent.statement, audit];
  }
  const yes = {
    ...({ person: { id: personId }, purpose: "whatsapp_visits", granted: true, source: "on_call" } as const),
    ...({ notice: ON_CALL_LINE.version, rule: "if_changed", ipHash: null, givenAt: now.toISOString() } as const),
  };
  return [recordConsent(db, yes).statement];
}

/** This call's own demo at the time asked, held and confirmed or its visit still then, and whether its confirmation was skipped. */
const ownDemo = (db: D1Database, callId: string, startsAt: string): Promise<{ readonly unsaid: number } | null> =>
  db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = h.appointment_id
           AND m.kind = 'consultation_confirmation' AND m.state = 'skipped') AS unsaid
       FROM slot_holds h WHERE h.call_id = ?1 AND h.starts_at = ?2 AND (${paidNotBooked("h")}
         OR EXISTS (SELECT 1 FROM appointments a WHERE a.id = h.appointment_id AND a.deleted_at IS NULL
           AND a.window_start = h.starts_at AND ${statusIn("a.status", VISIT_LIVE)} AND NOT ${CLIENT_MOVING}))`,
    )
    .bind(callId, startsAt)
    .first();

/** What they have already: the demo this call booked then, or whatever stands in the way of a new one. Null for nothing. */
async function already(booking: Booking, personId: string, asked: DemoAsked): Promise<BookingAnswer | null> {
  const { db, now, call } = booking;
  const { day, time, messages } = asked;
  const own = day && time ? await ownDemo(db, call.id, indiaInstant(day, time).toISOString()) : null;
  if (own === null || !day || !time) {
    const instead = await insteadOfOne(booking, personId);
    return instead?.answer === "times" ? null : instead;
  }
  const words = saidOfMessages(booking, personId, messages);
  if (words.length > 0) await db.batch(words);
  const canGo = own.unsaid === 0 && (await consentGiven(db, personId, "whatsapp_visits"));
  return { answer: "booked", visit: said(day, time, now), messages: canGo ? "yes" : "no" };
}

/**
 * Somebody new, and their lead, by the code a call that is settled makes them by: whatever comes of the time, they called.
 * Where the same request or the call's settling made them first, it is they, by their number: the call may be over by now.
 */
async function madeByCall(booking: Booking, name: string, pincode: string): Promise<string | null> {
  const { db, now, call, requestId, isTest, newLead } = booking;
  const { id, began: at, mobileE164 } = call;
  if (mobileE164 === null) return null;
  const personId = crypto.randomUUID();
  const caller = { id, personId, name, mobileE164, testRecord: isTest(name), requestId, now, at, isOnRecord: false };
  const lead = leadByCalling(db, caller);
  try {
    await withAttribution(db, personId, [...lead.statements, pincodeTold(db, personId, pincode)], now);
  } catch (error) {
    const theirs = await personOfNumber(db, mobileE164);
    if (theirs === null) throw error;
    return theirs;
  }
  await newLead(lead.id);
  return personId;
}

/** Whoever it is booked for, with the name and the pincode said kept where they had none; else what is said instead. */
async function bookedFor(booking: Booking, asked: DemoAsked, pincode: string): Promise<string | BookingAnswer> {
  const { db, now, call } = booking;
  const { personId } = call;
  const name = firstNameIn(asked.name);
  if (personId === null) return name === null ? NEED_NAME : ((await madeByCall(booking, name, pincode)) ?? CARE);
  const held = await db
    .prepare("SELECT trim(name) AS name FROM people WHERE id = ?1")
    .bind(personId)
    .first<string>("name");
  if (name === null && (held ?? "") === "") return NEED_NAME;
  const names = nameSaidOnCall(db, { personId, name, callId: call.id, at: call.began, now });
  await db.batch([...names, pincodeTold(db, personId, pincode)]);
  return personId;
}

/** Holds the time and books it: `care` where a demo is not free of charge then, or they are gone since. */
async function held(
  booking: Booking,
  personId: string,
  at: { readonly day: string; readonly time: string; readonly pincode: string; readonly messages: Messages | null },
): Promise<"looked" | "care"> {
  const { db, now, call, requestId, drives, bookHold, clearing, messagesKnown } = booking;
  const { day: date, time, pincode, messages } = at;
  const inputs = await readOpsInputs(db, now);
  const { opens, last } = bookableRange(now, inputs);
  if (date < opens || date > last) return "looked";
  const [offered, schedule] = await Promise.all([
    siteVisit(db, { plan: "consultation", date, pincode }),
    loadSlotSchedule(db),
  ]);
  if (offered === null) return "care";
  const asked = {
    ...({ personId, kind: "consultation", tier: undefined, technicianId: undefined, date, oneVisit: false } as const),
    ...{
      window: windowAt(time, schedule.on(date)),
      startsAt: indiaInstant(date, time),
      code: undefined,
      covers: undefined,
    },
  };
  const sold = await saleFor(db, asked, inputs, now);
  if (!sold.ok) return sold.refusal.code === "not_found" ? "care" : "looked";
  if (sold.sale.pays !== "nothing") return "care";
  const by = { actor: ASSISTANT, requestId, call: call.id };
  const onCall = { pincode, alongside: saidOfMessages(booking, personId, messages) };
  await clearing(personId, async () => {
    const terms = { closesAt: null, graceSeconds: inputs.paymentHold.grace * 60, by, drives, onCall };
    const hold = await holdForSale({ db, asked, sale: sold.sale, hold: terms, now });
    if (hold === null) return;
    if (messages !== null) messagesKnown(messages);
    await bookHold(hold.id);
  });
  return "looked";
}

/** Books the demo asked for, or says what stands in the way. `booked` is said only of one that is there to be read. */
export async function bookOnCall(booking: Booking, asked: DemoAsked): Promise<BookingAnswer> {
  const { db, call, messagesKnown } = booking;
  if (call.books !== "demo") return CARE;
  if (call.personId !== null) {
    const [has, agrees] = await Promise.all([
      already(booking, call.personId, asked),
      consentGiven(db, call.personId, "whatsapp_visits"),
    ]);
    if (agrees && asked.messages !== "no") messagesKnown("yes");
    if (has !== null) return has;
  }
  const pincode = await servedPlace(booking, asked.pincode);
  if (typeof pincode !== "string") return pincode.answer === "times" ? CARE : pincode;
  const personId = await bookedFor(booking, asked, pincode);
  if (typeof personId !== "string") return personId;
  // Somebody new may have been made meanwhile, by a request that has booked them by now.
  const has = call.personId === null ? await already(booking, personId, asked) : null;
  if (has !== null) return has;
  const { day, time, messages } = asked;
  if (day && time && (await held(booking, personId, { day, time, pincode, messages })) === "care") return CARE;
  const now = await already(booking, personId, asked);
  if (now !== null) return now;
  const theirs = { ...booking, call: { ...call, personId } };
  const instead = await notThen(theirs, pincode, { ...(day && { day }), ...(time && { time }) });
  return instead.answer === "times" ? CARE : instead;
}
