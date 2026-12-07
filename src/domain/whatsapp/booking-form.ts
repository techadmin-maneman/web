// The booking form inside WhatsApp (docs/decisions/0376-booking-inside-whatsapp.md): what each press in it is answered
// with. A pincode, then the visit, the address, and all of it to check; or, where we do not come yet, being told when we
// do. It books as the site's form does (../booking/public-booking.ts), for the number the form was sent to. Nothing is
// kept between presses: each one sends all that was filled in so far.

import { z } from "zod";
import { isPersonName } from "@maneman/web-kit/names";
import { WHATSAPP_FORM_NOTICES } from "../../config/notices.ts";
import { FORM_MARK, FORM_WORDS, type BookingScreen } from "../../config/whatsapp-forms.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import {
  notThereWords,
  PINCODE,
  planChoices,
  planWords,
  timeChoices,
  whenWords,
  whereWords,
} from "../../policy/booking-form.ts";
import { PLANS, type Plan } from "../../policy/one-visit.ts";
import { openDays, tellIfFullyBooked } from "../booking/open-windows.ts";
import type { FormRequest } from "../booking/public-booking.ts";
import { bookConsultation, type Booked, type NotBooked } from "../booking/public-consultation.ts";
import { joinTheWaitlist } from "../booking/public-waitlist.ts";
import { loadSlotSchedule } from "../booking/slot-times.ts";
import { pincodeOf, takesNewClientsOn } from "../clients/service-area.ts";
import type { AlertOnce } from "../platform/alerts.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import type { FormHolder } from "./booking-form-token.ts";

/** What the form shows next: a screen with what it fills in, or nothing more, once it is done. */
export interface FormAnswer {
  readonly screen: BookingScreen | "SUCCESS";
  readonly data: Readonly<Record<string, unknown>>;
}

/** What a press that books came to: done, or the screen that says why not. */
type FormOutcome = { readonly ok: true; readonly body: null } | { readonly ok: false; readonly answer: FormAnswer };

export interface BookingFormContext {
  /** The request, as the site's booking takes one. */
  readonly form: FormRequest;
  readonly holder: FormHolder;
  readonly token: string;
  readonly alertOnce: AlertOnce;
  /** The one visit's fit is paid for in the app before it starts (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). */
  readonly paysInApp: boolean;
  /** Books once, however often the same press comes; null while the first is still booking. */
  readonly once: (asked: object, book: () => Promise<FormOutcome>) => Promise<FormOutcome | null>;
  /** Says something in the chat. */
  readonly say: (text: string) => Promise<void>;
}

/** What a field holds: words, or, for a number's field, a number; a field left empty may not come at all. */
const Text = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => String(value ?? ""))
  .pipe(z.string().trim().max(300));
const Area = { pincode: Text, name: Text };
const Choice = { ...Area, plan: z.enum(PLANS), date: Text };
const Visit = { ...Choice, time: Text };
const Address = {
  ...Visit,
  // Checked when the visit was chosen, and read as a date and a time from here on.
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  flat: Text,
  building: Text,
  locality: Text,
  landmark: Text,
};

/** A press, as the form sends it (scripts/lib/booking-form.ts). */
export const Asked = z.discriminatedUnion("step", [
  z.object({ step: z.literal("area"), ...Area }),
  z.object({ step: z.literal("waitlist"), ...Area, typed: Text }),
  z.object({ step: z.literal("plan"), ...Choice }),
  z.object({ step: z.literal("date"), ...Choice }),
  z.object({ step: z.literal("visit"), ...Visit }),
  z.object({ step: z.literal("address"), ...Address }),
  z.object({ step: z.literal("book"), ...Address }),
]);
type Asked = z.infer<typeof Asked>;
type Of<Step extends Asked["step"]> = Extract<Asked, { step: Step }>;

/** The form as it opens. */
export const formOpens = (name: string): FormAnswer => ({ screen: "AREA", data: { name } });

const withError = (answer: FormAnswer, error: string | null): FormAnswer =>
  error === null ? answer : { ...answer, data: { ...answer.data, error_message: error } };

const wordsOf = (context: BookingFormContext) => FORM_WORDS[context.holder.language];

type OpenDays = Awaited<ReturnType<typeof openDays>>;

const openTimes = (day: OpenDays[number] | undefined): string[] =>
  (day?.starts ?? []).filter((start) => start.open).map((start) => start.time);

/** The fortnight's days at a pincode for each thing that may be booked, ops told where no consultation is left. */
async function daysAt(context: BookingFormContext, pincode: string): Promise<Readonly<Record<Plan, OpenDays>>> {
  const { db, now, selfServeBooking } = context.form;
  const [consultation, oneVisit] = await Promise.all([
    openDays(db, { plan: "consultation", pincode }, selfServeBooking, now),
    openDays(db, { plan: "one_visit", pincode }, selfServeBooking, now),
  ]);
  await tellIfFullyBooked(db, context.alertOnce, { plan: "consultation", pincode, days: consultation }, now);
  return { consultation, one_visit: oneVisit };
}

/** The visit's screen: what may be booked, the days still open for it, and one day's times. */
function visitScreen(
  context: BookingFormContext,
  days: Readonly<Record<Plan, OpenDays>>,
  asked: { readonly name: string; readonly plan: Plan; readonly date: string },
): FormAnswer {
  const isOpen = (day: OpenDays[number]) => openTimes(day).length > 0;
  const offered = PLANS.filter((plan) => days[plan].some(isOpen));
  const plan = offered.includes(asked.plan) ? asked.plan : (offered[0] ?? asked.plan);
  const all = days[plan];
  const day = all.find((each) => each.date === asked.date && isOpen(each)) ?? all.find(isOpen) ?? all[0];
  return {
    screen: "VISIT",
    data: {
      name: asked.name,
      plans: planChoices(offered.length === 0 ? [plan] : offered, context.holder.language, context.paysInApp),
      plan,
      date: day?.date ?? "",
      min_date: all[0]?.date ?? "",
      max_date: all.at(-1)?.date ?? "",
      closed_dates: all.filter((each) => !isOpen(each) && each !== day).map((each) => each.date),
      times: timeChoices(openTimes(day), context.holder.language),
    },
  };
}

/** Whether a pincode takes a new client; where it does not, the screen that says so. */
async function placeAt(context: BookingFormContext, asked: Pick<Of<"area">, "pincode" | "name">) {
  const { db, now } = context.form;
  const place = await pincodeOf(db, asked.pincode);
  if (place !== null && takesNewClientsOn(place, indiaDate(now))) return { place };
  const off: FormAnswer = {
    screen: "OFF",
    data: {
      heading: notThereWords(place?.area ?? null, context.holder.language),
      name: asked.name,
      ask_name: !isPersonName(asked.name),
    },
  };
  return { off };
}

/** The pincode: on to the visit, or to the list where we do not come yet. */
async function takeArea(context: BookingFormContext, asked: Of<"area">): Promise<FormAnswer> {
  const words = wordsOf(context);
  if (!PINCODE.test(asked.pincode)) return withError(formOpens(asked.name), words.area.invalid);
  const { off } = await placeAt(context, asked);
  if (off !== undefined) return off;
  const days = await daysAt(context, asked.pincode);
  const anyOpen = PLANS.some((plan) => days[plan].some((day) => openTimes(day).length > 0));
  if (!anyOpen) return withError(formOpens(asked.name), words.visit.full);
  return visitScreen(context, days, { name: asked.name, plan: "consultation", date: "" });
}

/** What to book, or the day, picked: that day's times. */
async function takeChoice(context: BookingFormContext, asked: Of<"plan" | "date">): Promise<FormAnswer> {
  const { visit } = wordsOf(context);
  const days = await daysAt(context, asked.pincode);
  const answer = visitScreen(context, days, asked);
  if (answer.data.plan !== asked.plan) return withError(answer, visit.full);
  return withError(answer, asked.step === "date" && answer.data.date !== asked.date ? visit.closed : null);
}

/** The visit chosen: on to the address, where its time is still open. */
async function takeVisit(context: BookingFormContext, asked: Of<"visit">): Promise<FormAnswer> {
  const { visit } = wordsOf(context);
  const days = await daysAt(context, asked.pincode);
  const times = openTimes(days[asked.plan].find((day) => day.date === asked.date));
  if (times.includes(asked.time)) return { screen: "ADDRESS", data: { name: asked.name } };
  return withError(visitScreen(context, days, asked), times.length === 0 ? visit.closed : visit.taken);
}

/** What is wrong with the name and the address; null where nothing is. */
function addressProblem(context: BookingFormContext, asked: Of<"address" | "book">): string | null {
  const { address } = wordsOf(context);
  if (asked.name === "") return address.noName;
  if (!isPersonName(asked.name)) return address.lettersOnly;
  return [asked.flat, asked.building, asked.locality].includes("") ? address.missing : null;
}

/** The last screen: the visit, when and where, and its button. */
async function checkScreen(context: BookingFormContext, asked: Of<"address" | "book">): Promise<FormAnswer> {
  const { db, now } = context.form;
  const { language } = context.holder;
  const [place, inputs] = await Promise.all([pincodeOf(db, asked.pincode), readOpsInputs(db, now)]);
  return {
    screen: "CHECK",
    data: {
      ...planWords(asked.plan, language),
      when: whenWords(asked, inputs.bookingRules.arrival, language),
      where: whereWords({ ...asked, city: place?.city ?? "" }, language),
    },
  };
}

/** The address: on to the last screen. */
async function takeAddress(context: BookingFormContext, asked: Of<"address">): Promise<FormAnswer> {
  const problem = addressProblem(context, asked);
  if (problem !== null) return withError({ screen: "ADDRESS", data: { name: asked.name } }, problem);
  return checkScreen(context, asked);
}

const DONE: FormOutcome = { ok: true, body: null };

/** The form is done, and WhatsApp closes it. */
const closes = (context: BookingFormContext): FormAnswer => ({
  screen: "SUCCESS",
  data: { extension_message_response: { params: { flow_token: context.token, [FORM_MARK]: "booking" } } },
});

/** Runs what books or lists, once, and answers with what it came to. */
async function finish(
  context: BookingFormContext,
  asked: Of<"book" | "waitlist">,
  stays: (error: string) => Promise<FormAnswer>,
  work: () => Promise<FormOutcome>,
): Promise<FormAnswer> {
  const outcome = await context.once(asked, work);
  if (outcome === null) return stays(wordsOf(context).failed);
  return outcome.ok ? closes(context) : outcome.answer;
}

/** The booking, in the window its time falls in. */
async function book(
  context: BookingFormContext,
  asked: Of<"book">,
): Promise<Booked | NotBooked | { ok: false; code: string }> {
  const { form, holder } = context;
  const [place, schedule] = await Promise.all([pincodeOf(form.db, asked.pincode), loadSlotSchedule(form.db)]);
  const startsAt = indiaInstant(asked.date, asked.time);
  const { window } = schedule.at(startsAt);
  if (place === null) return { ok: false, code: "not_bookable" };
  return bookConsultation(form, {
    name: asked.name,
    mobile: holder.mobileE164,
    pincode: asked.pincode,
    address: {
      line1: asked.building.slice(0, 120),
      line2: null,
      locality: asked.locality.slice(0, 80),
      city: place.city,
      pincode: asked.pincode,
      accessNotes: null,
      building: null,
      flat: asked.flat.slice(0, 40),
      floor: null,
      tower: null,
      landmark: asked.landmark === "" ? null : asked.landmark.slice(0, 120),
      placeId: null,
    },
    addressSession: null,
    date: asked.date,
    window,
    startsAt,
    lossExtent: null,
    turnstileToken: "",
    attribution: {},
    invite: null,
    toldNotice: null,
    source: "whatsapp_booking",
    notice: WHATSAPP_FORM_NOTICES[holder.language].booking,
    plan: asked.plan,
    discountCode: null,
    numberCodeId: null,
  });
}

/** Why a booking is refused that another time, or another day, may not be. */
const GONE: readonly string[] = ["taken", "not_bookable", "no_product", "invalid_request"];

/** All of it checked, and Book pressed. A number that books nothing is told why in the chat, as the site's form does. */
async function takeBooking(context: BookingFormContext, asked: Of<"book">): Promise<FormAnswer> {
  const words = wordsOf(context);
  const problem = addressProblem(context, asked);
  const stays = async (error: string) => withError(await checkScreen(context, asked), error);
  if (problem !== null) return stays(problem);
  return finish(context, asked, stays, async () => {
    const booked = await book(context, asked);
    if (booked.ok) {
      if (booked.state === "requested") await context.say(words.requested);
      return DONE;
    }
    if (booked.code === "rate_limited") return { ok: false, answer: await stays(words.tooMany) };
    return { ok: false, answer: await stays(GONE.includes(booked.code) ? words.check.taken : words.failed) };
  });
}

/** Tell me when you are, pressed where we do not come yet. */
async function takeWaitlist(context: BookingFormContext, asked: Of<"waitlist">): Promise<FormAnswer> {
  const words = wordsOf(context);
  const { form, holder } = context;
  const { off } = await placeAt(context, asked);
  const name = isPersonName(asked.name) ? asked.name : asked.typed;
  const stays = (error: string) => Promise.resolve(withError(off ?? formOpens(asked.name), error));
  if (!isPersonName(name)) return stays(name === "" ? words.address.noName : words.address.lettersOnly);
  return finish(context, asked, stays, async () => {
    const listed = await joinTheWaitlist(form, {
      name,
      mobile: holder.mobileE164,
      pincode: asked.pincode,
      lossExtent: null,
      launchAlert: true,
      turnstileToken: "",
      attribution: {},
      invite: null,
      toldNotice: null,
      source: "whatsapp_booking",
      notices: WHATSAPP_FORM_NOTICES[holder.language].waitlist,
    });
    if (listed.ok) return DONE;
    return { ok: false, answer: await stays(listed.code === "rate_limited" ? words.tooMany : words.failed) };
  });
}

/** Answers a press in the form. One that cannot be read starts it again. */
export async function answerBookingForm(context: BookingFormContext, pressed: unknown): Promise<FormAnswer> {
  const { data: asked } = Asked.safeParse(pressed);
  if (asked === undefined) return withError(formOpens(""), wordsOf(context).failed);
  switch (asked.step) {
    case "area":
      return takeArea(context, asked);
    case "waitlist":
      return takeWaitlist(context, asked);
    case "plan":
    case "date":
      return takeChoice(context, asked);
    case "visit":
      return takeVisit(context, asked);
    case "address":
      return takeAddress(context, asked);
    case "book":
      return takeBooking(context, asked);
  }
}
