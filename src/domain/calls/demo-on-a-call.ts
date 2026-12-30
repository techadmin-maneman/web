// The free times for a demo as a call offers them (docs/decisions/0473-free-times-on-a-call.md): the client's own offer,
// at the place the visit goes to, a few at a time, since they are heard and not read.

import type { BookingWindow } from "../../config/scheduling.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { indiaDate, indiaTime } from "../../lib/india-time.ts";
import { timeOfDay } from "../../lib/time-range.ts";
import { booksDemos } from "../../policy/call-kinds.ts";
import { windowAt } from "../../policy/slot-times.ts";
import { availability, bookableTypes, nextToCome } from "../booking/availability.ts";
import type { Fitting, Moving } from "../booking/occupancy.ts";
import { siteVisit } from "../booking/site-visit.ts";
import { loadSlotSchedule } from "../booking/slot-times.ts";
import { bookableRange } from "../booking/visit-booking.ts";
import { clientPincodeOf } from "../clients/places.ts";
import { currentAddress } from "../clients/profile.ts";
import { pincodeOf, takesNewClientsOn } from "../clients/service-area.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { daySaid } from "./day-said.ts";
import type { LiveCall } from "./whose-call.ts";

/** How many days are looked through, and the most of one day's times that are said. */
const DAYS_LOOKED = 14;
const MOST_OF_A_DAY = 8;

/** A time as the assistant says it, "Wed 30 Dec, 11:30 am", so that it works out no weekday itself. */
export interface TimeSaid {
  readonly day: string;
  readonly time: string;
  readonly said: string;
}

/** `call_care`: nothing the call may do for them, so they are passed to Care. */
export type TimesAnswer =
  | { readonly answer: "times" | "not_free"; readonly times: TimeSaid[] }
  | { readonly answer: "no_times" | "need_pincode" | "call_care" }
  | { readonly answer: "not_served"; readonly area: string | null }
  | { readonly answer: "has_visit"; readonly visit: TimeSaid };

export const CARE = { answer: "call_care" } as const;

export interface Asked {
  readonly db: D1Database;
  readonly now: Date;
  readonly call: LiveCall;
}

export const said = (day: string, time: string, now: Date): TimeSaid => ({
  ...{ day, time },
  said: `${daySaid(day, now)}, ${timeOfDay(time)}`,
});

/** Whether they are still on record: somebody erased or merged since the call was looked at is Care's. */
export const isOnRecord = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db.prepare("SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL").bind(personId).first()) !== null;

/** What they need instead of a new demo; null where they may book one. */
export async function insteadOfOne({ db, now }: Asked, personId: string): Promise<TimesAnswer | null> {
  const [visit, types] = await Promise.all([nextToCome(db, personId, now), bookableTypes(db, personId, now)]);
  if (visit !== null) return { answer: "has_visit", visit: said(indiaDate(visit), indiaTime(visit), now) };
  return types.includes("consultation") ? null : CARE;
}

/** Where the visit goes: their address, whatever pincode is said; with none, the one said, else the one on record. */
export async function placeOf(
  db: D1Database,
  personId: string | null,
  pincodeSaid: string | null,
): Promise<string | null> {
  if (personId === null) return pincodeSaid;
  const [address, onRecord] = await Promise.all([
    currentAddress(db, personId),
    db
      .prepare(`SELECT COALESCE(${clientPincodeOf("p")}, p.pincode) AS pincode FROM people p WHERE p.id = ?1`)
      .bind(personId)
      .first<string | null>("pincode"),
  ]);
  return address?.pincode ?? pincodeSaid ?? onRecord;
}

/** The pincode of a place they may have a demo at, or why there is none. */
export async function servedPlace({ db, now, call }: Asked, pincodeSaid: string | null): Promise<string | TimesAnswer> {
  const pincode = await placeOf(db, call.personId, pincodeSaid);
  if (pincode === null) return { answer: "need_pincode" };
  const held = await pincodeOf(db, pincode);
  return takesNewClientsOn(held, indiaDate(now)) ? pincode : { answer: "not_served", area: held?.area ?? null };
}

interface Free extends Pick<TimeSaid, "day" | "time"> {
  readonly window: BookingWindow;
}

/** What a call offers times for: the place, the days, the visit's length, and the visit itself where one is moved. */
export interface Offer {
  readonly pincode: string;
  readonly opens: string;
  readonly last: string;
  readonly visit: { readonly type: VisitType; readonly minutes: number; readonly fitting?: Fitting | null };
  readonly moving?: Moving;
  readonly isOffered: (day: string, time: string, window: BookingWindow) => boolean;
}

/** The first day looked at: the one asked for, where it may be booked. */
const lookedFrom = ({ opens, last }: Pick<Offer, "opens" | "last">, day: string | null): string =>
  day !== null && day > opens && day <= last ? day : opens;

/** A demo at a place, as it is offered from the day asked for; null where it is not free of charge then. */
export async function demoAt({ db, now }: Asked, pincode: string, day: string | null): Promise<Offer | null> {
  const range = bookableRange(now, await readOpsInputs(db, now));
  const demo = await siteVisit(db, { plan: "consultation", date: lookedFrom(range, day), pincode });
  if (demo === null) return null;
  const visit = { minutes: demo.service.minutes, type: "consultation" } as const;
  return { ...range, pincode, visit, isOffered: () => true };
}

/** Every time free for a visit in the days looked through. */
export async function freeTimes({ db, now, call }: Asked, offer: Offer, day: string | null): Promise<Free[]> {
  const { pincode, last, visit, moving, isOffered } = offer;
  const placing = { personId: call.personId, pincode, ...(moving && { moving }) };
  const [days, schedule] = await Promise.all([
    availability({ db, placing, from: lookedFrom(offer, day), days: DAYS_LOOKED, now, visit }),
    loadSlotSchedule(db),
  ]);
  return days
    .filter(({ date }) => date <= last)
    .flatMap(({ date, starts }) =>
      starts.map(({ time }) => ({ day: date, time, window: windowAt(time, schedule.on(date)) })),
    )
    .filter((each) => isOffered(each.day, each.time, each.window));
}

/** At most so many of a day's times, the first and the last among them. */
const spread = (all: readonly Free[]): readonly Free[] =>
  all.length <= MOST_OF_A_DAY
    ? all
    : Array.from({ length: MOST_OF_A_DAY }, (_, nth) =>
        all.at(Math.round((nth * (all.length - 1)) / (MOST_OF_A_DAY - 1))),
      ).flatMap((each) => each ?? []);

/** The next two, in different parts of a day where there are such, so that they have a real choice. */
function nextTwo(all: readonly Free[]): readonly Free[] {
  const [first, ...others] = all;
  if (first === undefined) return [];
  const second = others.find(({ window }) => window !== first.window) ?? others[0];
  return second === undefined ? [first] : [first, second];
}

/** What is said of a time that could not be booked: the next two from its day on. */
export async function notThen(asked: Asked, offer: Offer, { day, time }: Partial<TimeSaid>) {
  const free = await freeTimes(asked, offer, day ?? null);
  const others = nextTwo(free.filter((each) => each.day !== day || each.time !== time));
  if (others.length === 0) return { answer: "no_times" } as const;
  return { answer: "not_free", times: others.map((each) => said(each.day, each.time, asked.now)) } as const;
}

/** The free times said: those of the day asked for, else the next two. */
export function offered(free: readonly Free[], day: string | null, now: Date) {
  if (free.length === 0) return { answer: "no_times" } as const;
  const ofTheDay = day === null ? [] : free.filter((each) => each.day === day);
  const isAsAsked = day === null || ofTheDay.length > 0;
  const times = (ofTheDay.length > 0 ? spread(ofTheDay) : nextTwo(free)).map((each) => said(each.day, each.time, now));
  return { answer: isAsAsked ? "times" : "not_free", times } as const;
}

/** The free times to offer on a call for a demo, of the day they ask for or the next there are. */
export async function timesOnCall(
  asked: Asked,
  { pincode: pincodeSaid, day }: { readonly pincode: string | null; readonly day: string | null },
): Promise<TimesAnswer> {
  const { now, call } = asked;
  if (!booksDemos(call.books)) return CARE;
  const instead = call.personId === null ? null : await insteadOfOne(asked, call.personId);
  if (instead !== null) return instead;
  const pincode = await servedPlace(asked, pincodeSaid);
  if (typeof pincode !== "string") return pincode;
  const demo = await demoAt(asked, pincode, day);
  return demo === null ? CARE : offered(await freeTimes(asked, demo, day), day, now);
}
