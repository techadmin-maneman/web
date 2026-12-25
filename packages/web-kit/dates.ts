// Dates as the apps' designs write them: "Sat 21 Sep", "22 Aug", "14 Nov 2026". A
// visit's date is a calendar date in India (YYYY-MM-DD); an instant, such as
// when a consent was given, is shown as India's date.

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** India is five and a half hours ahead of UTC, all year: it keeps no summer time. */
const INDIA_OFFSET_MS = 330 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** "2026-09-24" as its numbered parts, month 1 to 12. */
function partsOf(isoDate: string): { year: number; month: number; day: number } {
  const [year = 1970, month = 1, day = 1] = isoDate.split("-").map(Number);
  return { year, month, day };
}

/** "2026-09-30", 2 → "2026-10-02". A calendar date moves by whole days, so no time zone applies. */
export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole minutes from one instant to another: negative when `to` is the earlier. */
export const minutesBetween = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / 60_000);

/**
 * India's calendar date at `nowMs`, YYYY-MM-DD, whatever zone the phone is set to. The client app passes apiNow(),
 * so a phone whose clock is out cannot move the day either.
 */
export const todayInIndia = (nowMs: number): string => new Date(nowMs + INDIA_OFFSET_MS).toISOString().slice(0, 10);

/** India's month at `nowMs`, YYYY-MM. */
export const monthInIndia = (nowMs: number): string => todayInIndia(nowMs).slice(0, 7);

/** The hour in India, 0 to 23, as Home's greeting goes by it. */
export const hourInIndia = (nowMs: number): number => new Date(nowMs + INDIA_OFFSET_MS).getUTCHours();

/** India's year at `nowMs`. */
export const yearInIndia = (nowMs: number): number => partsOf(todayInIndia(nowMs)).year;

/** An instant as India's wall clock, to be read with the getUTC methods: its date, hour and minute there. */
export function inIndia(isoInstant: string): Date {
  return new Date(new Date(isoInstant).getTime() + INDIA_OFFSET_MS);
}

/** A date and a time on India's clock as the instant they are: "2026-09-24", "09:00" → 2026-09-24T03:30:00Z. */
export function indiaInstant(date: string, time: string): Date {
  return new Date(Date.parse(`${date}T${time}:00Z`) - INDIA_OFFSET_MS);
}

/** The day of the week a calendar date falls on, 0 for Sunday. */
const weekdayOf = (isoDate: string): number => new Date(`${isoDate}T00:00:00Z`).getUTCDay();

/** "2026-08-22" → "22 Aug", as the job card dates the last visit. */
export function dayMonth(isoDate: string): string {
  const { month, day } = partsOf(isoDate);
  return `${String(day)} ${MONTHS[month - 1] ?? ""}`;
}

/**
 * A period's two ends, as every surface writes a range of days: within a month "15" and "22 Nov" ("15 to 22 Nov"),
 * across months "24 Oct" and "22 Nov"; the year written where the period is not in `thisYear`, after the last day
 * ("15 to 22 Nov 2027"), or after each where it runs from one year into the next ("24 Dec 2026" and "2 Jan 2027"); one
 * day, the same twice, for a sentence that says one day once.
 */
export function rangeEnds(fromIso: string, toIso: string, thisYear: number): readonly [string, string] {
  const [fromYear, toYear] = [partsOf(fromIso).year, partsOf(toIso).year];
  const withYear = (isoDate: string): string => `${dayMonth(isoDate)} ${String(partsOf(isoDate).year)}`;
  if (fromYear !== toYear) return [withYear(fromIso), withYear(toIso)];
  const to = toYear === thisYear ? dayMonth(toIso) : withYear(toIso);
  if (fromIso === toIso) return [to, to];
  return fromIso.slice(0, 7) === toIso.slice(0, 7) ? [String(partsOf(fromIso).day), to] : [dayMonth(fromIso), to];
}

/** "2026-11-29" → "2026-11-23": the Monday of a date's week, as a week is counted Monday to Sunday. */
export const weekStart = (isoDate: string): string => addDays(isoDate, -((weekdayOf(isoDate) + 6) % 7));

/** "2026-09-24" → "Thu": a day's weekday, as a list's dates lead with it. */
export const shortWeekday = (isoDate: string): string => DAYS[weekdayOf(isoDate)] ?? "";

/** "2026-09-24" → "Thu 24 Sep". */
export function shortDate(isoDate: string): string {
  return `${DAYS[weekdayOf(isoDate)] ?? ""} ${dayMonth(isoDate)}`;
}

/** "2026-09-24" → "Thursday 24 September", as a day's heading and a confirmation read it, on the site as well. */
export function weekdayDate(isoDate: string): string {
  const { month, day } = partsOf(isoDate);
  return `${weekdayName(isoDate)} ${String(day)} ${MONTH_NAMES[month - 1] ?? ""}`;
}

/** "2027-08-22" → "Sunday"'s short name, "Sun". */
export function weekdayName(isoDate: string): string {
  return WEEKDAYS[weekdayOf(isoDate)] ?? "";
}

/** "2027-08-22" → "22 Aug 2027". */
export function fullDate(isoDate: string): string {
  return `${dayMonth(isoDate)} ${String(partsOf(isoDate).year)}`;
}

/** "2027-08-22" → "22 Aug" in 2027, and "22 Aug 2027" in any other year: as the payments list dates its entries. */
export function listDate(isoDate: string, thisYear: number): string {
  return partsOf(isoDate).year === thisYear ? dayMonth(isoDate) : fullDate(isoDate);
}

/** "2028-03" → "Mar 2028", as the ops board heads a client's replacement. */
export function shortMonth(isoMonth: string): string {
  const [year = "", month] = isoMonth.split("-");
  return `${MONTHS[Number(month) - 1] ?? ""} ${year}`;
}

/** "2026-09" → "September 2026", as a statement names its month. */
export function fullMonth(isoMonth: string): string {
  const [year = "", month] = isoMonth.split("-");
  return `${MONTH_NAMES[Number(month) - 1] ?? ""} ${year}`;
}

/** "2028-03" → "March" in 2028, and "March 2028" in any other year: as listDate dates an entry. */
export function listMonth(isoMonth: string, thisYear: number): string {
  const [year = "", month] = isoMonth.split("-");
  const name = MONTH_NAMES[Number(month) - 1] ?? "";
  return year === String(thisYear) ? name : `${name} ${year}`;
}

/** An instant as India's calendar date, YYYY-MM-DD: "2026-09-21T20:00:00Z" → "2026-09-22". */
export function indiaDate(isoInstant: string): string {
  return inIndia(isoInstant).toISOString().slice(0, 10);
}

/**
 * An instant as India's clock in what the server writes, a message, an export or a note, and in words a screen puts
 * into one: "2026-09-22T03:44:00Z" → "9:14 am"; on the hour, "10 am". A screen's own times are clockOf's.
 */
export function indiaClock(isoInstant: string): string {
  const india = inIndia(isoInstant);
  const hours = india.getUTCHours();
  const minutes = india.getUTCMinutes();
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${String(hour)}${minutes === 0 ? "" : `:${String(minutes).padStart(2, "0")}`} ${hours < 12 ? "am" : "pm"}`;
}

/** An instant's time of day on India's clock, "HH:MM": "2026-09-22T06:00:00Z" → "11:30". */
export function indiaTimeOf(isoInstant: string): string {
  return inIndia(isoInstant).toISOString().slice(11, 16);
}

/**
 * A time of day on India's clock in what the server writes, a message, an export or a note: "09:30" → "9:30 am";
 * "17:00" → "5 pm". A screen's own times are clockAt's.
 */
export function dayClock(time: string): string {
  return indiaClock(indiaInstant("2026-01-01", time).toISOString());
}

/** A time of day as a screen writes one, its minutes always said: "17:00" → "5:00 pm"; "00:00" → "12:00 am". */
export function clockAt(time: string): string {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${String(hour)}:${String(minutes).padStart(2, "0")} ${hours % 24 < 12 ? "am" : "pm"}`;
}

/** An instant as India's clock on a screen, its minutes always said: "2026-09-22T03:30:00Z" → "9:00 am". */
export const clockOf = (isoInstant: string): string => clockAt(indiaTimeOf(isoInstant));

/**
 * Two times of day as a screen writes a stretch of the day. With "to", each end whole: "9:00 am to 12:00 pm". With the
 * dash, "am" or "pm" once where both ends share it: "10:00–10:30 am", "11:30 am–12:00 pm".
 */
export function clockRange(from: string, to: string, join: "to" | "dash"): string {
  const [start, end] = [clockAt(from), clockAt(to)];
  if (join === "to") return `${start} to ${end}`;
  return `${start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start}–${end}`;
}

/** An instant as India's calendar date, with the year: "2026-11-14T08:00:00Z" → "14 Nov 2026". */
export function longDate(isoInstant: string): string {
  const india = inIndia(isoInstant);
  return `${String(india.getUTCDate())} ${MONTHS[india.getUTCMonth()] ?? ""} ${String(india.getUTCFullYear())}`;
}
