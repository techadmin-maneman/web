// What a WhatsApp message's params say in Hindi (docs/decisions/0377-messages-in-hindi.md): a visit, a day, a time, a
// place and what was paid for are said differently there, where a name or an amount is not.

import type { VisitType } from "../config/visit-types.ts";
import { minuteOf } from "./day-plan.ts";
import { placeWords } from "./booking-form.ts";
import { hindiDate, hindiTimeRange } from "./hindi-dates.ts";

/** The params a message says differently in Hindi, by their number: {{2}} at 2. */
export type HindiParams = Readonly<Record<number, string>>;

/** A message as it may go in Hindi too. */
interface Message {
  readonly params: readonly string[];
  readonly hindi?: HindiParams;
}

/** The message's params as Hindi says them. */
export const hindiParams = ({ params, hindi = {} }: Message): string[] =>
  params.map((param, index) => hindi[index + 1] ?? param);

/** Each kind of visit, in words the approved texts' "आपका" agrees with. */
const HINDI_VISITS: Readonly<Record<VisitType, string>> = {
  consultation: "डेमो",
  first_fit: "फ़िट",
  service: "सर्विस अपॉइंटमेंट",
  replacement: "रिप्लेसमेंट",
};

/** A visit by its kind, or a consultation with the fit in the same visit. */
export const hindiVisit = (type: VisitType, oneVisit = false): string =>
  oneVisit ? "डेमो और फ़िट" : HINDI_VISITS[type];

/** From one time to another, as "11:30" and "12:00": "सुबह 11:30 से दोपहर 12". */
export const hindiHours = (hours: { readonly start: string; readonly end: string }): string =>
  hindiTimeRange(minuteOf(hours.start), minuteOf(hours.end));

/** The technician, whom no message names, as a param. */
export const unnamedTechnician = (param: number): HindiParams => ({ [param]: "आपके टेक्नीशियन" });

/** A place people wait for us to come to: the area ops named, else its pincode. */
export const hindiPlace = (area: string | null, pincode: string): string =>
  area === null ? `पिनकोड ${pincode}` : placeWords(area, "hi");

/** A visit's params, as the visit messages number them: {{2}} the visit, {{3}} its day, {{4}} its hours, {{5}} who comes. */
export const hindiVisitParams = (visit: {
  readonly type: VisitType;
  readonly oneVisit: boolean;
  readonly date: string;
  readonly hours: { readonly start: string; readonly end: string };
}): HindiParams => ({
  2: hindiVisit(visit.type, visit.oneVisit),
  3: hindiDate(visit.date),
  4: hindiHours(visit.hours),
  ...unnamedTechnician(5),
});

/** Free service visits, counted. */
export const hindiServiceVisits = (count: number): string => `${String(count)} सर्विस विज़िट`;

/** Where a refund goes back to, by what the English message calls it. */
const HINDI_DESTINATIONS: Readonly<Record<string, string>> = {
  card: "कार्ड",
  "bank account": "बैंक अकाउंट",
  "payment method": "पेमेंट के तरीके",
};

/** The param that says where a refund goes back to, from its English; none where the message says no such thing. */
export function hindiRefundTo(param: number, english: string | undefined): HindiParams {
  const hindi = HINDI_DESTINATIONS[english ?? ""];
  return hindi === undefined ? {} : { [param]: hindi };
}

/** What a receipt is for, from its English: a service visit, or a hair patch, whose own name stays as it is. */
export const hindiPaidFor = (english: string): string =>
  english === "service visit" ? HINDI_VISITS.service : english.replace(/hair patch$/i, "हेयर पैच");
