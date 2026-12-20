// Leads and Clients narrowed to those who wear another brand's hair patch
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).

import { keptWhole } from "@maneman/web-kit/kept-whole";

export const ownPatchList = {
  /** The filter's choice, in both lists. */
  own: "Own hair patch",
  any: "Any hair patch",
  patch: "Hair patch",
  added: "Added",
  servicesDone: "Services done",
  lastService: "Last service",
  nextDue: "Next due",
  brandNotKnown: "Brand not known",
  /** Its type and when it is due to be replaced, on one line. */
  kindEnds: (kind: string, month: string) => keptWhole(`${kind}, replace due ${month}`),
  /** Beneath the day they were added, where it was not staff in the console. */
  addedFrom: { demo: "At a demo", service: "At a service", booking: "Booked online", questions: "In their app" },
  /** The same after the day, on one line: "18 Oct, booked online". */
  addedThen: { demo: "at a demo", service: "at a service", booking: "booked online", questions: "in their app" },
  /** Beneath the next due day, where it is a visit already booked. */
  booked: "Booked",
  /** On a phone's row, where no column says what the day is. */
  due: (day: string) => keptWhole(`Due ${day}`),
  serviceDue: (day: string) => keptWhole(`Service due ${day}`),
};
