// Outside production, ?state=<arrival|served|unserved|booked|questions|answered|requested|expired|listed> opens a state of the landing
// directly, with the design's own pincodes and number, for the fidelity screenshots and the browser tests.

import { useEffect } from "preact/hooks";
import { WINDOW_TIMES } from "@rules/config/scheduling.ts";
import { useLatest } from "../useLatest.ts";
import type { PincodeAnswer, ReferralConsultation } from "../../lib/api.ts";
import { indiaTomorrow } from "../../lib/dates.ts";
import type { BookedQuestions, Booking, Listing } from "./outcomes.ts";
import type { PersonFields } from "./useTurnstileForm.ts";

const PREVIEW_STATES = [
  "arrival",
  "served",
  "unserved",
  "booked",
  "questions",
  "answered",
  "requested",
  "expired",
  "listed",
] as const;
type PreviewState = (typeof PREVIEW_STATES)[number];

const SAMPLE = {
  served: { pincode: "122018", served: true, area: "Sector 65", city: "Gurgaon", own_patch_sold: true },
  unserved: { pincode: "400050", served: false, area: "Bandra", city: "Mumbai", own_patch_sold: false },
  mobile: "98100 04417",
  questions: { token: "preview", stage: true, remedies: true, skin: true },
} satisfies Record<string, PincodeAnswer | BookedQuestions | string>;

/** On /book, the name and number its first step would have kept, ahead of a pincode's answer. */
export const PREVIEW_PERSON: PersonFields = { name: "Karan Bhatia", mobile: SAMPLE.mobile, consent: true, terms: true };

/** A state's name from the address, if it is one. */
function previewNamed(name: string | null): PreviewState | undefined {
  return PREVIEW_STATES.find((state) => state === name);
}

/** The answer a ?state= preview of the confirmation opens with. */
function sampleBooking(state: keyof typeof QUESTIONS_AT): Booking {
  const result: ReferralConsultation = {
    state: state === "requested" ? "requested" : "booked",
    date: indiaTomorrow(),
    window: "morning",
    hours: WINDOW_TIMES.morning,
    starts_at: null,
    arrives_by: null,
    area: SAMPLE.served.area,
    credits: state !== "expired",
    invite: state === "expired" ? "expired" : "valid",
    one_visit: false,
    questions: state === "requested" ? null : SAMPLE.questions,
    person_key: null,
  };
  return { plan: "consultation", result, mobile: SAMPLE.mobile, code: null, paysInApp: false };
}

/** Where a preview of the confirmation is with its questions. */
const QUESTIONS_AT = {
  booked: null,
  questions: "asked",
  answered: "answered",
  requested: null,
  expired: null,
} as const;

/** What a preview opens the page on: a pincode's answer, or a confirmation. */
type Preview =
  | { readonly kind: "answer"; readonly answer: PincodeAnswer }
  /** `questions`: where the page is with what it asks, past the confirmation; null for the confirmation. */
  | {
      readonly kind: "booked";
      readonly booking: Booking;
      readonly questions: (typeof QUESTIONS_AT)[keyof typeof QUESTIONS_AT];
    }
  | { readonly kind: "listed"; readonly listing: Listing };

/** What each state opens with; the arrival is the page as it loads. */
function previewOf(state: PreviewState | undefined): Preview | null {
  if (state === undefined || state === "arrival") return null;
  if (state === "served") return { kind: "answer", answer: SAMPLE.served };
  if (state === "unserved") return { kind: "answer", answer: SAMPLE.unserved };
  if (state === "listed") {
    const { area, pincode } = SAMPLE.unserved;
    return { kind: "listed", listing: { area, credits: true, invite: "valid", pincode, alerted: true } };
  }
  return { kind: "booked", booking: sampleBooking(state), questions: QUESTIONS_AT[state] };
}

/** The preview the address asks for, opened once, only where previews are allowed (never in production). */
export function usePreview(allowed: boolean, open: (preview: Preview) => void): void {
  const opening = useLatest(open);
  useEffect(() => {
    if (!allowed) return;
    const preview = previewOf(previewNamed(new URLSearchParams(location.search).get("state")));
    if (preview !== null) opening.current(preview);
  }, [allowed, opening]);
}
