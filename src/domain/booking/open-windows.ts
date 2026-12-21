// The days and windows the site's booking form can book, asked before the form is filled in. Each is answered as
// bookConsultation (src/domain/booking/public-booking.ts) would take a booking in it: a slot someone is free for, a request
// ops fix the hour of, or not at all. The answer names nobody.

import { BOOKING_DAYS, BOOKING_WINDOWS, type BookingWindow } from "../../config/scheduling.ts";
import { startGrid, type GridStart } from "../../policy/start-times.ts";
import { readOpsInputs, type OpsInputs } from "../platform/ops-settings.ts";
import { addDays, indiaDate, indiaInstant, indiaTime } from "../../lib/india-time.ts";
import { minuteOf, timeOf } from "../../policy/day-plan.ts";
import { planStartsIn, type Plan } from "../../policy/one-visit.ts";
import { linkOpenUntil } from "../../policy/pay-by-link.ts";
import { siteVisit } from "./site-visit.ts";
import { availability } from "./availability.ts";
import { ONE_VISIT_FIT, type Fitting } from "./occupancy.ts";
import { loadSlotSchedule } from "./slot-times.ts";
import { windowTimesOf, type WindowTimes } from "../../policy/slot-times.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { AlertOnce } from "../platform/alerts.ts";

/** A day the form offers, and whether booking each of its windows, and each of its starts, would be taken. */
interface OpenDay {
  readonly date: string;
  readonly windows: Readonly<Record<BookingWindow, boolean>>;
  /** Each window's hours that day. */
  readonly hours: Readonly<Record<BookingWindow, WindowTimes>>;
  /** The day's starts a step apart (docs/decisions/0210-booking-by-start-time.md), each open or taken. */
  readonly starts: readonly GridStart[];
  /** What booking the day costs, in paise, as its city has it; null where nothing is paid to book. */
  readonly price: number | null;
}

/** A plan's kind of visit, as the rule for booking today and the client's own choices name it. */
const TYPE_OF_PLAN = { consultation: "consultation", one_visit: "first_fit", own_patch: "service" } as const;
const typeOfPlan = (plan: Plan) => TYPE_OF_PLAN[plan];

/**
 * The fortnight the form offers, in India: from today where ops let the plan's visit be booked for today, the app's
 * rule (src/domain/booking/start-offers.ts), else from tomorrow. Today's earliest start is the lead time from now.
 */
export function siteDays(
  plan: Plan,
  inputs: OpsInputs,
  now: Date,
): { readonly first: string; readonly days: number; readonly earliestToday: string | null } {
  const today = indiaDate(now);
  if (inputs.sameDayBooking[typeOfPlan(plan)] !== "yes") {
    return { first: addDays(today, 1), days: BOOKING_DAYS, earliestToday: null };
  }
  const earliest = minuteOf(indiaTime(now)) + inputs.bookingRules.lead * 60;
  return { first: today, days: BOOKING_DAYS, earliestToday: timeOf(Math.min(earliest, 24 * 60 - 1)) };
}

/** Whether a service of the client's own patch is sold at a pincode at all, for a form to list it or not. */
export async function ownPatchSold(db: D1Database, pincode: string, site: SiteBooking, now: Date): Promise<boolean> {
  if (!site.selfServe || !site.paysOnline) return false;
  return (await siteVisit(db, { plan: "own_patch", date: addDays(indiaDate(now), 1), pincode })) !== null;
}

/** How a booking on a day is taken: not at all, as a request ops fix the hour of, or as a slot of this length. */
type DayBooking =
  | { readonly by: "nothing" }
  | { readonly by: "request" }
  | { readonly by: "slot"; readonly minutes: number; readonly price: number | null };

/** How the site takes bookings now: whether clients book for themselves, and whether they can pay online. */
export interface SiteBooking {
  readonly selfServe: boolean;
  readonly paysOnline: boolean;
}

/** What the form asks the days of: the plan, at a pincode; `addOns`, those asked with a service of their own patch. */
interface OpenAsked {
  readonly plan: Plan;
  readonly pincode: string;
  readonly addOns?: readonly string[];
}

/**
 * One visit with no hair system offered is refused, and a service of the client's own patch is booked paid or not at
 * all; a consultation or one visit the site cannot hold is asked of ops.
 */
async function dayBooking(
  db: D1Database,
  { plan, pincode, addOns }: OpenAsked,
  date: string,
  site: SiteBooking,
): Promise<DayBooking> {
  // A city may price a service of its own, and what is paid to book is said beside the day.
  const visit = await siteVisit(db, { plan, date, pincode: plan === "own_patch" ? pincode : null, addOns });
  if (plan === "own_patch") {
    if (visit === null || !site.selfServe || !site.paysOnline) return { by: "nothing" };
  }
  if (visit === null) return plan === "one_visit" ? { by: "nothing" } : { by: "request" };
  if (!site.selfServe) return { by: "request" };
  return { by: "slot", minutes: visit.service.minutes, price: plan === "own_patch" ? visit.price.amount : null };
}

/** The windows and starts someone is free in, for each length a slot is held for, keyed "minutes/date". */
async function freeWindows(
  db: D1Database,
  asked: {
    readonly bookings: readonly DayBooking[];
    readonly pincode: string;
    readonly fitting: Fitting | null;
    readonly type: ReturnType<typeof typeOfPlan>;
  },
  range: { readonly first: string; readonly days: number },
  now: Date,
): Promise<{ windows: Map<string, Set<BookingWindow>>; starts: Map<string, string[]> }> {
  const { bookings, pincode, fitting, type } = asked;
  const lengths = new Set(bookings.flatMap((booking) => (booking.by === "slot" ? [booking.minutes] : [])));
  const free = new Map<string, Set<BookingWindow>>();
  const starts = new Map<string, string[]>();
  for (const minutes of lengths) {
    for (const day of await availability({
      db,
      // Only the technicians in the pincode's city can take it.
      placing: { personId: null, pincode },
      // Its kind, so today is offered as the app offers it.
      visit: { minutes, fitting, type },
      from: range.first,
      days: range.days,
      now,
    })) {
      const open = day.windows.filter((offer) => offer.open).map((offer) => offer.window);
      free.set(`${String(minutes)}/${day.date}`, new Set(open));
      starts.set(
        `${String(minutes)}/${day.date}`,
        day.starts.map((start) => start.time),
      );
    }
  }
  return { windows: free, starts };
}

/** The length a request's grid is laid out for, which ops fix the hour of. */
const REQUEST_MINUTES = 60;

const minutesOf = (booking: DayBooking): number => (booking.by === "slot" ? booking.minutes : REQUEST_MINUTES);

/**
 * Today's starts in a window the form may ask ops for: on the day's grid, as startsOfDay lays a request's out, from
 * the lead time on. A request for today is taken only at one of them, or, with no start chosen, where one is.
 */
export function requestStartsToday(
  window: BookingWindow,
  hours: Readonly<Record<BookingWindow, WindowTimes>>,
  inputs: OpsInputs,
  earliest: string,
): string[] {
  const grid = startGrid(
    {
      hours: inputs.workingHours,
      step: inputs.bookingRules.step,
      minutes: REQUEST_MINUTES + inputs.bookingRules.wrap_up,
    },
    [],
  );
  return grid
    .map((start) => start.time)
    .filter((time) => time >= earliest && time >= hours[window].start && time < hours[window].end);
}

/** Whether a plan's visit may start at a time: in one of the day's windows that the plan starts in. */
const startsAt = (plan: Plan, hours: OpenDay["hours"], time: string): boolean =>
  BOOKING_WINDOWS.some(
    (window) => planStartsIn(plan, window) && time >= hours[window].start && time < hours[window].end,
  );

/** A day's starts that booking the plan would be taken at: "11:30". */
export const openStarts = (plan: Plan, day: OpenDay): string[] =>
  day.starts.filter(({ time, open }) => open && startsAt(plan, day.hours, time)).map(({ time }) => time);

/**
 * A day's grid of starts on the form: open where a slot is free at it and, for a visit paid for by link, its link can
 * still be paid before it; or, for a day the form asks ops to fix the hour of, every start in a window the plan may
 * start in; none on a day nothing is booked.
 */
function startsOfDay(day: {
  readonly booking: DayBooking;
  readonly plan: Plan;
  readonly hours: Readonly<Record<BookingWindow, WindowTimes>>;
  readonly inputs: OpsInputs;
  readonly free: readonly string[] | undefined;
  /** Today's first start, the lead time from now; null on any other day. */
  readonly earliest: string | null;
  /** Whether a start can still be booked by a link paid before it. */
  readonly payable: (time: string) => boolean;
}): GridStart[] {
  const { booking, inputs } = day;
  if (booking.by === "nothing") return [];
  const grid = startGrid(
    {
      hours: inputs.workingHours,
      step: inputs.bookingRules.step,
      minutes: minutesOf(booking) + inputs.bookingRules.wrap_up,
    },
    day.free ?? [],
  );
  if (booking.by === "slot") return grid.map(({ time, open }) => ({ time, open: open && day.payable(time) }));
  const startable = (time: string) =>
    (day.earliest === null || time >= day.earliest) && startsAt(day.plan, day.hours, time);
  return grid.map(({ time }) => ({ time, open: startable(time) }));
}

/**
 * The days the form offers at a pincode (siteDays), each window open where booking it would be taken; with add-ons,
 * for the visit grown by them and at its price with them.
 */
export async function openDays(db: D1Database, asked: OpenAsked, site: SiteBooking, now: Date): Promise<OpenDay[]> {
  const { plan, pincode } = asked;
  const inputs = await readOpsInputs(db, now);
  const range = siteDays(plan, inputs, now);
  const dates = Array.from({ length: range.days }, (_, index) => addDays(range.first, index));
  const days = await Promise.all(
    dates.map(async (date) => ({ date, booking: await dayBooking(db, asked, date, site) })),
  );
  // The one visit fits a hair system, which only a technician trained to fit takes.
  const asking = {
    bookings: days.map((day) => day.booking),
    pincode,
    fitting: plan === "one_visit" ? ONE_VISIT_FIT : null,
    type: typeOfPlan(plan),
  };
  const [free, schedule] = await Promise.all([freeWindows(db, asking, range, now), loadSlotSchedule(db)]);
  const today = indiaDate(now);

  return days.map(({ date, booking }) => {
    const hours = windowTimesOf(schedule.on(date));
    const starts = startsOfDay({
      booking,
      plan,
      hours,
      inputs,
      free: free.starts.get(`${String(minutesOf(booking))}/${date}`),
      earliest: date === today ? range.earliestToday : null,
      payable: (time) =>
        plan !== "own_patch" || linkOpenUntil(now, indiaInstant(date, time), inputs.paymentLinks) !== null,
    });
    const isOpen = (window: BookingWindow): boolean => {
      if (!planStartsIn(plan, window) || booking.by === "nothing") return false;
      // A request, or a visit paid for by link, is open where a start in the window is.
      if (booking.by === "request" || plan === "own_patch") {
        return starts.some(
          (start) => start.open && start.time >= hours[window].start && start.time < hours[window].end,
        );
      }
      return free.windows.get(`${String(booking.minutes)}/${date}`)?.has(window) ?? false;
    };
    return {
      date,
      windows: { morning: isOpen("morning"), afternoon: isOpen("afternoon"), evening: isOpen("evening") },
      hours,
      starts,
      price: booking.by === "slot" ? booking.price : null,
    };
  });
}

/**
 * Ops told, once a day a city, when the form finds no consultation window open in the next fortnight at a pincode
 * served: every technician there is booked up, and clients are sent to WhatsApp instead. A one visit's days can be
 * shut by its hair systems, not by the technicians, so it tells nothing.
 */
export async function tellIfFullyBooked(
  db: D1Database,
  alertOnce: AlertOnce,
  asked: { readonly plan: Plan; readonly pincode: string; readonly days: readonly OpenDay[] },
  now: Date,
): Promise<void> {
  if (asked.plan !== "consultation" || asked.days.length === 0) return;
  if (asked.days.some((day) => Object.values(day.windows).some(Boolean))) return;
  const city = await db
    .prepare("SELECT city FROM serviceable_pincodes WHERE pincode = ?1")
    .bind(asked.pincode)
    .first<string>("city");
  if (city === null) return;
  await alertOnce({
    key: `fully_booked:${city}:${indiaDate(now)}`,
    message: ALERT_WORDS.fully_booked({ city, days: asked.days.length }),
    link: "/dispatch",
  });
}
