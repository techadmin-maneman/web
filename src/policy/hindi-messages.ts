// What a WhatsApp message's params say in Hindi (docs/decisions/0377-messages-in-hindi.md): a visit, a day, a time and a
// place are said differently there, where a name or an amount is not.

import { minuteOf } from "./day-plan.ts";
import { placeWords } from "./booking-form.ts";
import { hindiDate, hindiTimeRange } from "./hindi-dates.ts";

/** The params a message says differently in Hindi, by their number: {{2}} at 2. */
export type HindiParams = Readonly<Record<number, string>>;

/** A message as it may go in Hindi too; only one about the consultation, or before it, has Hindi params. */
interface Message {
  readonly params: readonly string[];
  readonly hindi?: HindiParams;
}

/** The message's params as Hindi says them. */
export const hindiParams = ({ params, hindi = {} }: Message): string[] =>
  params.map((param, index) => hindi[index + 1] ?? param);

/** A consultation, or one with the fit in the same visit. */
export const hindiVisit = (oneVisit: boolean): string => (oneVisit ? "कंसल्टेशन और फ़िट" : "कंसल्टेशन");

/** A service visit. */
export const HINDI_SERVICE = "सर्विस विज़िट";

/** From one time to another, as "11:30" and "12:00": "सुबह 11:30 से दोपहर 12". */
export const hindiHours = (hours: { readonly start: string; readonly end: string }): string =>
  hindiTimeRange(minuteOf(hours.start), minuteOf(hours.end));

/** A technician the client is not told the name of yet, as a param; none where they are. */
export const unnamedTechnician = (param: number, technician: string | null): HindiParams =>
  technician === null ? { [param]: "हमारे टेक्नीशियन" } : {};

/** A place people wait for us to come to: the area ops named, else its pincode. */
export const hindiPlace = (area: string | null, pincode: string): string =>
  area === null ? `पिनकोड ${pincode}` : placeWords(area, "hi");

/** A visit's params, as the visit messages number them: {{2}} the visit, {{3}} its day, {{4}} its hours, {{5}} who comes. */
export const hindiVisitParams = (visit: {
  readonly oneVisit: boolean;
  readonly date: string;
  readonly hours: { readonly start: string; readonly end: string };
  readonly technician: string | null;
}): HindiParams => ({
  2: hindiVisit(visit.oneVisit),
  3: hindiDate(visit.date),
  4: hindiHours(visit.hours),
  ...unnamedTechnician(5, visit.technician),
});
