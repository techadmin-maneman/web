// A booking or a waitlist place from a public form: the site's own (./consultations.ts) or an invite's landing
// (./referral-landing.ts). Each door says only what it adds (the invite, how the friend hears of the fit, where the
// hair loss is, how the visitor came, a discount code); both book the same way, once for the request's
// Idempotency-Key, and answer alike: 201 with what was made, or why nothing was for a number we know, or the refusal.
// Either way the number was proved, so the answer carries the key PostHog measures its owner under, and a booking's the
// questions left to ask before the visit (docs/decisions/0395-the-questions-once-booked.md).

import type { Context } from "hono";
import type { AppEnv } from "../../http/context.ts";
import {
  bookConsultation,
  type Booked,
  type ConsultationRequest,
  type NotBooked,
  type StandingCode,
} from "../../domain/booking/public-consultation.ts";
import type { Refusal } from "../../domain/booking/public-booking.ts";
import { joinTheWaitlist, type WaitlistRequest } from "../../domain/booking/public-waitlist.ts";
import { loadSlotSchedule, type SlotSchedule } from "../../domain/booking/slot-times.ts";
import { hairQuestionsFor } from "../../domain/clients/hair-profiles.ts";
import { questionsToken } from "../../domain/visits/questions-token.ts";
import { windowTimesOf, type WindowTimes } from "../../policy/slot-times.ts";
import { answerKeyed, onceForKey } from "../../http/idempotency.ts";
import { formRequest } from "../../http/public-form.ts";
import { usageKeyOf } from "../../http/usage-key.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { MINUTE_MS } from "../../lib/durations.ts";

/** The request as its Idempotency-Key is kept: the route it came to, the key, and what was sent. */
interface Keyed {
  readonly route: string;
  readonly key: string | undefined;
  readonly request: object;
}

/** A code as it stands on a site booking: what it takes off comes off the hair system's price when they pay. */
function standingCodeBody(standing: StandingCode | null) {
  if (standing === null) return null;
  const { kind, value, cap } = standing.terms;
  return { code: standing.code, kind, value, cap };
}

/** When the booking is: the window and its hours that day, and its start with the end of the arrival window after it. */
interface BookedTimes {
  readonly hours: WindowTimes;
  readonly arrivalMinutes: number;
}

/** A visit's start and the end of its arrival window after it; both null for a request ops fix the hour of. */
function startAndArrival(startsAt: Date | null, arrivalMinutes: number) {
  if (startsAt === null) return { starts_at: null, arrives_by: null };
  const arrives = new Date(startsAt.getTime() + arrivalMinutes * MINUTE_MS);
  return { starts_at: startsAt.toISOString(), arrives_by: arrives.toISOString() };
}

/** What every booking answers: the day, the window and its hours, the start and the arrival, the area, credits and invite. */
function bookedBody(booked: Booked, { hours, arrivalMinutes }: BookedTimes) {
  const { date, window, area, credits, invite, plan, startsAt } = booked;
  const { starts_at, arrives_by } = startAndArrival(startsAt, arrivalMinutes);
  return { date, window, hours, starts_at, arrives_by, area, credits, invite, one_visit: plan === "one_visit" };
}

/** What a booking on an invite's page answers, where nothing is paid for before it is booked. */
export function bookedOnInvite(booked: Booked, times: BookedTimes) {
  if (booked.state === "to_pay") throw new Error("an invite's page books no visit paid for by link");
  return { ...bookedBody(booked, times), state: booked.state };
}

/** What a number we know is answered when nothing is booked: why, with its consultation still to come where it has one. */
function notBookedBody(known: NotBooked, schedule: SlotSchedule, arrivalMinutes: number) {
  const { state, reason, consultation } = known;
  if (consultation === null) return { state, reason, consultation: null };
  const { date, window, startsAt } = consultation;
  const hours = windowTimesOf(schedule.on(date))[window];
  return { state, reason, consultation: { date, window, hours, ...startAndArrival(startsAt, arrivalMinutes) } };
}

/** What a booking on the site's own page answers: the same, with the link it waits on and its discount code as it stands. */
export const bookedOnSite = (booked: Booked, times: BookedTimes) => ({
  ...bookedBody(booked, times),
  state: booked.state,
  pay_url: booked.payLink?.url ?? null,
  hold_id: booked.payLink?.holdId ?? null,
  discount_code: standingCodeBody(booked.discountCode),
});

/** The key PostHog measures the number's owner under; null where it may not (src/http/usage-key.ts). */
interface PersonKey {
  readonly person_key: string | null;
}

/** The questions a booking's answer asks, with the token they are answered with; null for a request, or with none left. */
async function questionsOf(c: Context<AppEnv>, booked: Booked | NotBooked) {
  if (booked.state !== "booked") return null;
  const asked = await hairQuestionsFor(c.env.DB, booked.personId);
  if (asked === null) return null;
  const token = await questionsToken(c.var.config.settings.tryon.linkSigningKey, booked.personId, c.var.deps.now());
  return { token, ...asked };
}

/** A consultation, or a consultation and fit, booked from a form, and answered as the door answers it. */
export async function bookFromForm<Body>(
  c: Context<AppEnv>,
  keyed: Keyed,
  request: () => Promise<ConsultationRequest>,
  answerOf: (booked: Booked, times: BookedTimes) => Body,
) {
  type Made = Body & { readonly questions: Awaited<ReturnType<typeof questionsOf>> };
  type Answered = { readonly ok: true; readonly body: (Made | ReturnType<typeof notBookedBody>) & PersonKey } | Refusal;
  const run = await onceForKey(c, keyed, async (): Promise<Answered> => {
    // The day's times are read beside the booking, so the answer waits on no further trip.
    const [booked, schedule, inputs] = await Promise.all([
      request().then((asked) => bookConsultation(formRequest(c), asked)),
      loadSlotSchedule(c.env.DB),
      opsInputs(c),
    ]);
    if (!booked.ok) return booked;
    const [personKey, questions] = await Promise.all([usageKeyOf(c, booked.personId), questionsOf(c, booked)]);
    const key = { person_key: personKey };
    if (booked.state === "not_booked") {
      return { ok: true as const, body: { ...notBookedBody(booked, schedule, inputs.bookingRules.arrival), ...key } };
    }
    const hours = windowTimesOf(schedule.on(booked.date))[booked.window];
    const body = answerOf(booked, { hours, arrivalMinutes: inputs.bookingRules.arrival });
    return { ok: true as const, body: { ...body, questions, ...key } };
  });
  return answerKeyed(c, run);
}

/** A place on the waitlist for a pincode we do not serve yet, from a form. */
export async function joinWaitlistFromForm(c: Context<AppEnv>, keyed: Keyed, request: () => Promise<WaitlistRequest>) {
  const run = await onceForKey(c, keyed, async () => {
    const listed = await joinTheWaitlist(formRequest(c), await request());
    if (!listed.ok) return listed;
    return { ok: true as const, body: { area: listed.area, credits: listed.credits, invite: listed.invite } };
  });
  return answerKeyed(c, run);
}
