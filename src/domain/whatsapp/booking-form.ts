// The booking form inside WhatsApp (docs/decisions/0376-booking-inside-whatsapp.md): what each press in it is answered
// with. A pincode, then the visit, the address, and all of it to check; or, where we do not come yet, being told when we
// do. It books as the site's form does (../booking/public-booking.ts), for the number the form was sent to. Nothing is
// kept between presses: each one sends all that was filled in so far.

import { z } from "zod";
import { formLine } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { isPersonName } from "@maneman/web-kit/names";
import { WHATSAPP_FORM_NOTICES } from "../../config/notices-in-whatsapp.ts";
import { FORM_MARK, FORM_WORDS, type BookingScreen } from "../../config/whatsapp-forms.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import {
  notBookedWords,
  notThereWords,
  PINCODE,
  planChoices,
  planWords,
  timeChoices,
  whenWords,
  whereWords,
} from "../../policy/booking-form.ts";
import { PLANS, type Plan } from "../../policy/one-visit.ts";
import { liveVisitOf } from "../booking/availability.ts";
import { personWithMobile } from "../booking/form-person.ts";
import { ownPatchOnLink } from "../booking/own-patch-from-form.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { siteVisit } from "../booking/site-visit.ts";
import { openDays, openStarts, tellIfFullyBooked } from "../booking/open-windows.ts";
import type { FormRequest, Refusal } from "../booking/public-booking.ts";
import { bookConsultation, type Booked, type NotBooked } from "../booking/public-consultation.ts";
import { joinTheWaitlist } from "../booking/public-waitlist.ts";
import { loadSlotSchedule } from "../booking/slot-times.ts";
import { pincodeOf, takesNewClientsOn, type Pincode } from "../clients/service-area.ts";
import type { AlertOnce } from "../platform/alerts.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { FormText, withError, type FormAnswer, type OncePerPress } from "./form-answer.ts";
import type { FormHolder } from "./form-token.ts";
import {
  AS_TYPED,
  asTyped,
  buildingChoices,
  typedForSearch,
  whereBooked,
  wherePicked,
  type FindBuildings,
  type Where,
} from "./building-step.ts";
import { currentAddress } from "../clients/profile.ts";

/** What the form shows next: one of its screens, or nothing more, once it is done. */
type BookingAnswer = FormAnswer<BookingScreen | "SUCCESS">;

/** What a press that books or lists came to: done, the visit it booked named; or the screen that says why not. */
type FormOutcome =
  | { readonly ok: true; readonly body: { readonly visit: string | null } }
  | { readonly ok: false; readonly answer: BookingAnswer };

export interface BookingFormContext {
  /** The request, as the site's booking takes one. */
  readonly form: FormRequest;
  readonly holder: FormHolder;
  readonly token: string;
  readonly alertOnce: AlertOnce;
  /** The one visit's fit is paid for in the app before it starts (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). */
  readonly paysInApp: boolean;
  readonly once: OncePerPress<FormOutcome>;
  /** Says something in the chat. */
  readonly say: (text: string) => Promise<void>;
  readonly findBuildings: FindBuildings;
}

const Area = { pincode: FormText, name: FormText };
/** Once the first screen has checked the pincode. */
const Place = { ...Area, pincode: FormText.pipe(z.string().regex(PINCODE)) };
const Choice = { ...Place, plan: z.enum(PLANS), date: FormText };
const Visit = { ...Choice, time: FormText };
/** The visit picked by someone who has come back to the pincode; before that, there is none to send. */
const PickedBefore = { plan: z.enum(PLANS).catch("consultation"), date: z.iso.date().catch("") };
const Address = {
  ...Visit,
  // Checked when the visit was chosen, and read as a date and a time from here on.
  date: z.iso.date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  flat: FormText,
  building: FormText,
  locality: FormText,
  landmark: FormText,
};
/** Google's place picked, or none; and the search's session, a UUID we made, or none. */
const Picked = {
  place: FormText.pipe(z.string().regex(/^[\w-]{0,300}$/)),
  session: FormText.pipe(z.union([z.literal(""), z.uuid()])),
};

/** A press, as the form sends it (scripts/lib/booking-form.ts). */
export const Asked = z.discriminatedUnion("step", [
  z.object({ step: z.literal("area"), ...Area, ...PickedBefore }),
  z.object({ step: z.literal("waitlist"), ...Place, typed: FormText }),
  z.object({ step: z.literal("plan"), ...Choice }),
  z.object({ step: z.literal("date"), ...Choice }),
  z.object({ step: z.literal("visit"), ...Visit, typed: FormText }),
  z.object({ step: z.literal("address"), ...Address }),
  z.object({ step: z.literal("building"), ...Address, ...Picked, session: FormText.pipe(z.uuid()) }),
  z.object({ step: z.literal("book"), ...Address, ...Picked }),
]);
type Asked = z.infer<typeof Asked>;
type Of<Step extends Asked["step"]> = Extract<Asked, { step: Step }>;

/** The form as it opens. */
export const bookingFormOpens = (name: string): BookingAnswer => ({ screen: "AREA", data: { name } });

const wordsOf = (context: BookingFormContext) => FORM_WORDS[context.holder.language];

type OpenDays = Awaited<ReturnType<typeof openDays>>;

/** A day's times for what they picked; none on a day the form does not offer it. */
function timesOn(days: Readonly<Record<Plan, OpenDays>>, plan: Plan, date: string): string[] {
  const day = days[plan].find((each) => each.date === date);
  return day === undefined ? [] : openStarts(plan, day);
}

const hasStart = (plan: Plan) => (day: OpenDays[number]) => openStarts(plan, day).length > 0;

/** What a day picked costs to book, or, before one is, the first with a time left, in paise; null for nothing. */
const priceOn = (days: OpenDays, date: string): number | null =>
  (days.find((day) => day.date === date) ?? days.find(hasStart("own_patch")))?.price ?? null;

/** What is left to book in the fortnight. */
const leftIn = (days: Readonly<Record<Plan, OpenDays>>): Plan[] =>
  PLANS.filter((plan) => days[plan].some(hasStart(plan)));

/** A pincode as we hold it, and whether someone new may book there. */
async function placeAt({ form: { db, now } }: BookingFormContext, pincode: string) {
  const place = await pincodeOf(db, pincode);
  return { place, takesNew: takesNewClientsOn(place, indiaDate(now)) };
}

/** That no one new may book at the pincode any more, as the form says it; null where they may. */
const notThere = (context: BookingFormContext, { takesNew }: { readonly takesNew: boolean }): string | null =>
  takesNew ? null : wordsOf(context).area.gone;

/** What may be booked at a pincode in the fortnight, ops told where no consultation is left. */
async function offerAt(context: BookingFormContext, pincode: string) {
  const { db, now, selfServeBooking } = context.form;
  const site = { selfServe: selfServeBooking, paysOnline: context.form.links !== null };
  const [consultation, oneVisit, ownPatch, at] = await Promise.all([
    openDays(db, { plan: "consultation", pincode }, site, now),
    openDays(db, { plan: "one_visit", pincode }, site, now),
    openDays(db, { plan: "own_patch", pincode }, site, now),
    placeAt(context, pincode),
  ]);
  if (at.takesNew) {
    await tellIfFullyBooked(db, context.alertOnce, { plan: "consultation", pincode, days: consultation }, now);
  }
  const days: Readonly<Record<Plan, OpenDays>> = { consultation, one_visit: oneVisit, own_patch: ownPatch };
  return { days, notThere: notThere(context, at) };
}
type Offer = Awaited<ReturnType<typeof offerAt>>;

/**
 * The visit's screen: what may be booked, the days still open for it, and the times of the day they picked. The form
 * never picks a day for them: WhatsApp keeps the one on the screen, so the times would be another day's.
 */
function visitScreen(
  context: BookingFormContext,
  days: Readonly<Record<Plan, OpenDays>>,
  asked: { readonly name: string; readonly plan: Plan; readonly date: string },
): BookingAnswer {
  const offered = leftIn(days);
  const plan = offered.includes(asked.plan) ? asked.plan : (offered[0] ?? asked.plan);
  const all = days[plan];
  return {
    screen: "VISIT",
    data: {
      name: asked.name,
      plans: planChoices(offered.length === 0 ? [plan] : offered, context.holder.language, {
        paysInApp: context.paysInApp,
        ownPatch: priceOn(days.own_patch, asked.date),
      }),
      plan,
      min_date: all[0]?.date ?? "",
      max_date: all.at(-1)?.date ?? "",
      closed_dates: all.filter((day) => !hasStart(plan)(day)).map((day) => day.date),
      times: timeChoices(asked.date === "" ? null : timesOn(days, plan, asked.date), context.holder.language),
    },
  };
}

/** The screen of a pincode where no one new may book yet. */
const offScreen = (context: BookingFormContext, place: Pincode | null, name: string): BookingAnswer => ({
  screen: "OFF",
  data: {
    heading: notThereWords(place?.area ?? null, context.holder.language),
    name,
    ask_name: !isPersonName(name),
  },
});

/** The pincode: on to the visit, or to the list where we do not come yet. */
async function takeArea(context: BookingFormContext, asked: Of<"area">): Promise<BookingAnswer> {
  const words = wordsOf(context);
  if (!PINCODE.test(asked.pincode)) return withError(bookingFormOpens(asked.name), words.area.invalid);
  const { place, takesNew } = await placeAt(context, asked.pincode);
  if (!takesNew) return offScreen(context, place, asked.name);
  const offer = await offerAt(context, asked.pincode);
  if (leftIn(offer.days).length === 0) return withError(bookingFormOpens(asked.name), words.visit.full);
  return withError(
    visitScreen(context, offer.days, asked),
    asked.date === "" ? null : choiceProblem(context, offer, asked),
  );
}

/** Why what they picked cannot be booked, or not on that day; null where it can. */
function choiceProblem(
  context: BookingFormContext,
  { days, notThere }: Offer,
  asked: { readonly plan: Plan; readonly date: string },
): string | null {
  if (notThere !== null) return notThere;
  const { visit } = wordsOf(context);
  const left = leftIn(days);
  if (left.length === 0) return visit.full;
  if (!left.includes(asked.plan)) return visit.pickedFull;
  return asked.date !== "" && timesOn(days, asked.plan, asked.date).length === 0 ? visit.closed : null;
}

/** What to book, or the day, picked: that day's times. */
async function takeChoice(context: BookingFormContext, asked: Of<"plan" | "date">): Promise<BookingAnswer> {
  const offer = await offerAt(context, asked.pincode);
  return withError(visitScreen(context, offer.days, asked), choiceProblem(context, offer, asked));
}

/** The visit chosen: on to the address, where its time is still open. */
async function takeVisit(context: BookingFormContext, asked: Of<"visit">): Promise<BookingAnswer> {
  const { visit } = wordsOf(context);
  const offer = await offerAt(context, asked.pincode);
  const problem = choiceProblem(context, offer, asked);
  if (problem === null && timesOn(offer.days, asked.plan, asked.date).includes(asked.time)) {
    const name = isPersonName(asked.typed) ? asked.typed : asked.name;
    // WhatsApp marks a name given as empty as one still to enter, so one we do not know is left out.
    return { screen: "ADDRESS", data: name === "" ? {} : { name } };
  }
  return withError(
    visitScreen(context, offer.days, asked),
    problem ?? (asked.date === "" ? visit.closed : visit.taken),
  );
}

/** What is wrong with the name and the address; null where nothing is. */
function addressProblem(context: BookingFormContext, asked: Of<"address" | "book">): string | null {
  const { address } = wordsOf(context);
  if (asked.name === "") return address.noName;
  if (!isPersonName(asked.name)) return address.lettersOnly;
  return [asked.flat, asked.building, asked.locality].includes("") ? address.missing : null;
}

/** The last screen: the visit, when and where, and its button. */
async function checkScreen(
  context: BookingFormContext,
  asked: Of<"address" | "building" | "book">,
  where: Where,
): Promise<BookingAnswer> {
  const { db, now } = context.form;
  const { language } = context.holder;
  const [place, inputs, visit] = await Promise.all([
    pincodeOf(db, asked.pincode),
    readOpsInputs(db, now),
    asked.plan === "own_patch" ? siteVisit(db, asked.plan, asked.date, asked.pincode) : null,
  ]);
  return {
    screen: "CHECK",
    data: {
      ...planWords(asked.plan, language),
      pays: visit !== null,
      to_pay: visit === null ? "" : rupees(visit.price.amount),
      when: formLine(whenWords(asked, inputs.bookingRules.arrival, language)),
      where: whereWords(
        { ...asked, building: where.building, locality: where.locality, city: place?.city ?? "" },
        language,
      ),
      building: where.building,
      locality: where.locality,
      place: where.place,
      session: where.session,
    },
  };
}

/** Whether the number's person has an address on their account, which a visit booked here goes to (ADR 0081). */
async function hasAddressOnAccount({ form, holder }: BookingFormContext): Promise<boolean> {
  const known = await personWithMobile(form.db, holder.mobileE164);
  return known !== null && (await currentAddress(form.db, known)) !== null;
}

/**
 * The address: on to Google's buildings for it, or, where it finds none, to the last screen. A number with an address
 * on its account is not searched for: the visit goes there, whatever is typed.
 */
async function takeAddress(context: BookingFormContext, asked: Of<"address">): Promise<BookingAnswer> {
  const problem = addressProblem(context, asked);
  const stays: BookingAnswer = { screen: "ADDRESS", data: { name: asked.name } };
  if (problem !== null) return withError(stays, problem);
  if (await hasAddressOnAccount(context)) return checkScreen(context, asked, asTyped(asked));
  const session = crypto.randomUUID();
  const found = await context.findBuildings(typedForSearch(asked), asked.pincode, session);
  if (found === null || found.length === 0) return checkScreen(context, asked, asTyped(asked));
  return { screen: "BUILDING", data: { buildings: buildingChoices(found, context.holder.language), session } };
}

/** The building picked, found again in its session for its name and area, or "It's not listed": on to the last screen. */
async function takeBuilding(context: BookingFormContext, asked: Of<"building">): Promise<BookingAnswer> {
  if (asked.place === AS_TYPED) return checkScreen(context, asked, asTyped(asked));
  const found = await context.findBuildings(typedForSearch(asked), asked.pincode, asked.session);
  return checkScreen(context, asked, wherePicked(asked, found, asked));
}

const LISTED: FormOutcome = { ok: true, body: { visit: null } };
const booked = (): FormOutcome => ({ ok: true, body: { visit: crypto.randomUUID() } });

/** The form is done, and WhatsApp closes it. */
const closes = (context: BookingFormContext): BookingAnswer => ({
  screen: "SUCCESS",
  data: { extension_message_response: { params: { flow_token: context.token, [FORM_MARK]: "booking" } } },
});

/** Whether what the number asked for is still at that time: a service of their own patch booked, or still to be paid for. */
async function isBookedAt(context: BookingFormContext, asked: Of<"book">): Promise<boolean> {
  const { db, now } = context.form;
  const personId = await personWithMobile(db, context.holder.mobileE164);
  if (personId === null) return false;
  const at = indiaInstant(asked.date, asked.time).getTime();
  const ownPatch = asked.plan === "own_patch";
  const of = ownPatch ? { type: "service" as const, tier: OWN_PATCH_TIER } : { type: "consultation" as const };
  const visit = await liveVisitOf(db, personId, { ...of, now });
  if (visit?.startsAt?.getTime() === at) return true;
  const waiting = ownPatch ? await ownPatchOnLink(db, personId, now) : null;
  return waiting !== null && waiting.url !== null && waiting.startsAt.getTime() === at;
}

/**
 * Runs what books or lists, once. The same press runs once more where the visit an earlier one booked, named `after`,
 * has been moved or cancelled since.
 */
async function runOnce(
  context: BookingFormContext,
  asked: Of<"book" | "waitlist">,
  work: () => Promise<FormOutcome>,
  after: string | null = null,
): ReturnType<BookingFormContext["once"]> {
  const run = await context.once({ ...asked, after }, work);
  const earlier = run?.again === true && run.outcome.ok ? run.outcome.body.visit : null;
  if (earlier === null || asked.step === "waitlist" || (await isBookedAt(context, asked))) return run;
  return runOnce(context, asked, work, earlier);
}

/** Runs what books or lists, and answers with what it came to. */
async function finish(
  context: BookingFormContext,
  asked: Of<"book" | "waitlist">,
  stays: (error: string) => Promise<BookingAnswer>,
  work: () => Promise<FormOutcome>,
): Promise<BookingAnswer> {
  const run = await runOnce(context, asked, work);
  if (run === null) return stays(wordsOf(context).failed);
  return run.outcome.ok ? closes(context) : run.outcome.answer;
}

/** The booking, in the window its time falls in. */
async function book(context: BookingFormContext, asked: Of<"book">): Promise<Booked | NotBooked | Refusal> {
  const { form, holder } = context;
  const picked = whereBooked(asked);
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
      placeId: picked.place === "" ? null : picked.place,
    },
    addressSession: picked.session === "" ? null : picked.session,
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

/** All of it checked, and Book pressed. */
async function takeBooking(context: BookingFormContext, asked: Of<"book">): Promise<BookingAnswer> {
  const words = wordsOf(context);
  const problem = addressProblem(context, asked);
  const stays = async (error: string) => withError(await checkScreen(context, asked, whereBooked(asked)), error);
  if (problem !== null) return stays(problem);
  return finish(context, asked, stays, async () => {
    const made = await book(context, asked);
    if (made.ok && made.state === "not_booked") {
      const { arrival } = (await readOpsInputs(context.form.db, context.form.now)).bookingRules;
      const why = notBookedWords(made.reason, made.consultation, arrival, context.holder.language);
      return { ok: false, answer: await stays(why) };
    }
    if (made.ok) {
      // Its payment link is in the chat, and the visit is booked once it is paid.
      if (made.state !== "requested") return booked();
      await context.say(words.requested);
      return LISTED;
    }
    if (made.code === "rate_limited") return { ok: false, answer: await stays(words.tooMany) };
    if (!GONE.includes(made.code)) return { ok: false, answer: await stays(words.failed) };
    const gone = notThere(context, await placeAt(context, asked.pincode)) ?? words.check.taken;
    return { ok: false, answer: await stays(gone) };
  });
}

/** Tell me when you are, pressed where we do not come yet. */
async function takeWaitlist(context: BookingFormContext, asked: Of<"waitlist">): Promise<BookingAnswer> {
  const words = wordsOf(context);
  const { form, holder } = context;
  const { place } = await placeAt(context, asked.pincode);
  const name = isPersonName(asked.name) ? asked.name : asked.typed;
  const stays = (error: string) => Promise.resolve(withError(offScreen(context, place, asked.name), error));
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
    if (listed.ok) return LISTED;
    return { ok: false, answer: await stays(listed.code === "rate_limited" ? words.tooMany : words.failed) };
  });
}

/** Answers a press in the form; null for one that cannot be read. */
export async function answerBookingForm(context: BookingFormContext, pressed: unknown): Promise<BookingAnswer | null> {
  const { data: asked } = Asked.safeParse(pressed);
  if (asked === undefined) return null;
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
    case "building":
      return takeBuilding(context, asked);
    case "book":
      return takeBooking(context, asked);
  }
}
