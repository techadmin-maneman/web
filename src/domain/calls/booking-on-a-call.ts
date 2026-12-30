// A demo booked on a call (docs/decisions/0475-a-demo-booked-on-a-call.md), by the rules the console books by: once a call,
// for whoever the call is with, and never beside another of theirs. A request asked again finds what the first one booked.

import { VISIT_LIVE, statusIn } from "../../config/statuses.ts";
import { indiaInstant } from "../../lib/india-time.ts";
import { personOfNumber } from "../../lib/second-numbers.ts";
import { booksDemos } from "../../policy/call-kinds.ts";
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
import {
  agreedOnCall,
  type Messages,
  refusedBeforeKnown,
  refusedOnCall,
  hearsOfTheVisit,
} from "../messages/said-on-a-call.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { noToMessages } from "./calls-heard.ts";
import {
  type Asked,
  CARE,
  demoAt,
  insteadOfOne,
  isOnRecord,
  notThen,
  said,
  servedPlace,
  type TimeSaid,
  type TimesAnswer,
} from "./demo-on-a-call.ts";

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
  /** Their answer to the notice ON_CALL_LINE; null where they gave none. */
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
  const { db, now, call, requestId } = booking;
  const { day, time, messages } = asked;
  const startsAt = day && time ? indiaInstant(day, time).toISOString() : null;
  const found = startsAt === null ? null : await ownDemo(db, call.id, startsAt);
  if (found === null || startsAt === null || !day || !time) {
    const instead = await insteadOfOne(booking, personId);
    return instead?.answer === "times" ? null : instead;
  }
  const isYes = messages === "yes";
  if (isYes) await db.batch(agreedOnCall(db, { callId: call.id, personId, requestId, now }));
  // Read again after the yes: its confirmation may have been skipped just before it.
  const own = isYes ? await ownDemo(db, call.id, startsAt) : found;
  const canGo = own?.unsaid === 0 && (await hearsOfTheVisit(db, personId));
  return { answer: "booked", visit: said(day, time, now), messages: canGo ? "yes" : "no" };
}

/**
 * Somebody new, and their lead, by the code a call that is settled makes them by: whatever comes of the time, they called.
 * Where the same request or the call's settling made them first, it is they: the call may be over by now.
 */
async function madeByCall(booking: Booking, name: string, pincode: string): Promise<string | null> {
  const { db, now, call, requestId, isTest, newLead } = booking;
  const { id, began: at, mobileE164 } = call;
  if (mobileE164 === null) return null;
  const personId = crypto.randomUUID();
  const caller = { id, personId, name, mobileE164, testRecord: isTest(name), requestId, now, at, isOnRecord: false };
  const lead = leadByCalling(db, caller);
  const no = refusedBeforeKnown(db, { callId: id, personId, requestId, now });
  try {
    await withAttribution(db, personId, [...lead.statements, pincodeTold(db, personId, pincode), ...no], now);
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
  const words = { callId: call.id, personId, requestId, now };
  const onCall = { pincode, alongside: (messages === "yes" ? agreedOnCall : refusedBeforeKnown)(db, words) };
  await clearing(personId, async () => {
    const terms = { closesAt: null, graceSeconds: inputs.paymentHold.grace * 60, by, drives, onCall };
    const hold = await holdForSale({ db, asked, sale: sold.sale, hold: terms, now });
    if (hold === null) return;
    const agrees = hearsOfTheVisit(db, personId).then((yes) => {
      messagesKnown(yes ? "yes" : "no");
    });
    await Promise.all([bookHold(hold.id), agrees]);
  });
  return "looked";
}

/** Keeps a no to messages as soon as it is heard, whatever comes of the time; a yes is kept with the visit it is for. */
export async function keepNo(
  { db, now, requestId, call }: Pick<Booking, "db" | "now" | "requestId" | "call">,
  messages: Messages | null,
): Promise<void> {
  if (messages !== "no") return;
  const said = { callId: call.id, requestId, now };
  if (call.personId !== null) {
    await db.batch(refusedOnCall(db, { ...said, personId: call.personId }));
    return;
  }
  await noToMessages(db, call.id, now).run();
  // Made a person meanwhile, by a request whose yes may have gone before this no.
  const personId = call.mobileE164 === null ? null : await personOfNumber(db, call.mobileE164);
  if (personId !== null) await db.batch(refusedBeforeKnown(db, { ...said, personId }));
}

/** Books the demo asked for, or says what stands in the way. `booked` is said only of one that is there to be read. */
export async function bookOnCall(booking: Booking, asked: DemoAsked): Promise<BookingAnswer> {
  const { db, call, messagesKnown } = booking;
  if (!booksDemos(call.books)) return CARE;
  await keepNo(booking, asked.messages);
  if (call.personId !== null) {
    const [has, agrees] = await Promise.all([
      already(booking, call.personId, asked),
      hearsOfTheVisit(db, call.personId),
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
  if (!(await isOnRecord(db, personId))) return CARE;
  const theirs = { ...booking, call: { ...call, personId } };
  const demo = await demoAt(theirs, pincode, day);
  return demo === null ? CARE : notThen(theirs, demo, { ...(day && { day }), ...(time && { time }) });
}
