// What the booking form inside WhatsApp says of a visit (docs/decisions/0376-booking-inside-whatsapp.md), in the language
// the client chose: its times, its choices, and all of it to check before they book.

import { addressLine } from "@maneman/web-kit/address";
import { shortDate } from "@maneman/web-kit/dates";
import { formLine } from "@maneman/web-kit/kept-whole";
import { rupees } from "@maneman/web-kit/money";
import { FORM_WORDS, HINDI_PLACES } from "../config/whatsapp-forms.ts";
import type { ChatLanguage } from "../config/whatsapp-menu.ts";
import { indiaTime } from "../lib/india-time.ts";
import { timeOfDay, timeRange } from "../lib/time-range.ts";
import { minuteOf, timeOf } from "./day-plan.ts";
import { hindiDate, hindiTime, hindiTimeRange } from "./hindi-dates.ts";
import type { Plan } from "./one-visit.ts";
import type { NotBookedFromSite } from "./site-booking.ts";

/** A choice in a list of the form's. */
export interface FormChoice {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  readonly enabled?: boolean;
}

/** A pincode as the form takes one: six digits, and never starting with 0 or 9. */
export const PINCODE = /^[1-8]\d{5}$/;

/** A place as the language says it. */
export const placeWords = (name: string, language: ChatLanguage): string =>
  language === "hi" ? (HINDI_PLACES[name] ?? name) : name;

/** "We’re not in Faridabad yet", or not there where the place has no name. */
export function notThereWords(area: string | null, language: ChatLanguage): string {
  const { heading, headingUnnamed } = FORM_WORDS[language].off;
  return formLine(area === null ? headingUnnamed : heading.replace("{area}", placeWords(area, language)));
}

/** What the choices say of being paid for: where the one visit's fit is, and what a service of their own patch costs. */
interface PlanPrices {
  readonly paysInApp: boolean;
  /** In paise; null while it is not sold, when the form does not list it. */
  readonly ownPatch: number | null;
}

/** What may be booked, as the form lists it. */
export function planChoices(
  plans: readonly Plan[],
  language: ChatLanguage,
  { paysInApp, ownPatch }: PlanPrices,
): FormChoice[] {
  const { visit } = FORM_WORDS[language];
  const all: Readonly<Record<Plan, FormChoice>> = {
    consultation: { id: "consultation", title: visit.consultation },
    one_visit: {
      id: "one_visit",
      title: visit.oneVisit,
      description: formLine(paysInApp ? visit.paidInApp : visit.paidByLink),
    },
    own_patch: {
      id: "own_patch",
      title: visit.ownPatch,
      ...(ownPatch === null ? {} : { description: formLine(visit.ownPatchPaid.replace("{price}", rupees(ownPatch))) }),
    },
  };
  return plans.map((plan) => all[plan]);
}

/**
 * A day's open starts, as the form lists them; one that cannot be chosen where none is left, or no day is picked yet
 * (null).
 */
export function timeChoices(times: readonly string[] | null, language: ChatLanguage): FormChoice[] {
  const { date, fullDay } = FORM_WORDS[language].visit;
  if (times === null) return [{ id: "none", title: date, enabled: false }];
  if (times.length === 0) return [{ id: "none", title: fullDay, enabled: false }];
  return times.map((time) => ({
    id: time,
    title: language === "hi" ? hindiTime(minuteOf(time)) : timeOfDay(time),
  }));
}

/** When the technician comes: "Thu 10 Dec, 11:30 am–12 noon", "गुरु 10 दिसंबर, सुबह 11:30 से दोपहर 12". */
export function whenWords(
  visit: { readonly date: string; readonly time: string },
  arrivalMinutes: number,
  language: ChatLanguage,
): string {
  const from = minuteOf(visit.time);
  return language === "hi"
    ? `${hindiDate(visit.date)}, ${hindiTimeRange(from, from + arrivalMinutes)}`
    : `${shortDate(visit.date)}, ${timeRange(visit.time, timeOf(from + arrivalMinutes))}`;
}

/** Why a number we know books nothing, and the consultation it has already: its day, and its time where it has one. */
export function notBookedWords(
  reason: NotBookedFromSite,
  consultation: { readonly date: string; readonly startsAt: Date | null } | null,
  arrivalMinutes: number,
  language: ChatLanguage,
): string {
  const words = FORM_WORDS[language].notBooked[reason];
  if (consultation === null) return words;
  const { date, startsAt } = consultation;
  if (startsAt === null) return words.replace("{when}", language === "hi" ? hindiDate(date) : shortDate(date));
  return words.replace("{when}", whenWords({ date, time: indiaTime(startsAt) }, arrivalMinutes, language));
}

/** Where they come: "B-1204, Palm Grove Heights, Sector 52, Gurgaon 122018". */
export const whereWords = (
  address: {
    readonly flat: string;
    readonly building: string;
    readonly locality: string;
    readonly city: string;
    readonly pincode: string;
  },
  language: ChatLanguage,
): string =>
  addressLine({
    flat: address.flat,
    line1: address.building,
    locality: address.locality,
    city: placeWords(address.city, language),
    pincode: address.pincode,
  });

/** The visit as the last screen names it, and its button. */
export function planWords(plan: Plan, language: ChatLanguage): { readonly visit: string; readonly book: string } {
  const { check, visit } = FORM_WORDS[language];
  const words = {
    consultation: { visit: check.consultation, book: check.book },
    one_visit: { visit: visit.oneVisit, book: check.bookOneVisit },
    own_patch: { visit: check.ownPatch, book: check.bookOwnPatch },
  } as const satisfies Record<Plan, unknown>;
  return words[plan];
}
