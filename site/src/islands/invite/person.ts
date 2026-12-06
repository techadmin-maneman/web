// The person a booking form is for, as every form holds them (./useTurnstileForm.ts).

import { LANDING_LINE } from "@rules/config/notices.ts";

/** The name, the number and the agreements. */
export interface PersonFields {
  name: string;
  /** As the field shows it, "98100 00000"; mobileToSend reads it. */
  mobile: string;
  consent: boolean;
  /** The terms and the privacy policy, ticked by the visitor; null on a form that books nothing, the waitlist. */
  terms: boolean | null;
  /**
   * The line they agreed under where it was not the form's own boxes: a city page's hero form's (ADR 0364), which /book
   * goes on from. None for the rest.
   */
  notice?: typeof LANDING_LINE.version;
}

/**
 * A consultation form's fields before anything is typed here: empty, the WhatsApp line ticked (ADR 0213), and the terms
 * for the visitor to tick themselves.
 */
export const PERSON_START: PersonFields = { name: "", mobile: "", consent: true, terms: false };

/**
 * The person once their name or number is changed on /book: the lead that follows is agreed under /book's boxes, so it
 * and its booking record them, not a city page's hero's line kept before.
 */
export function agreedHere(person: PersonFields): PersonFields {
  const { notice, ...here } = person;
  return here;
}

/** A city page's hero form before anything is typed: its one line is the agreement, so nothing is left to tick. */
export const HERO_START: PersonFields = {
  name: "",
  mobile: "",
  consent: true,
  terms: true,
  notice: LANDING_LINE.version,
};
