// What the booking pages show, as one state each thing the visitor does moves on: the step the page is at, the name
// and number /book kept first, the plan chosen, the confirmation once there is one, and the questions it asks
// (docs/decisions/0395-the-questions-once-booked.md). The browser's history and the
// forms' requests are the island's (./usePageFlow.ts); this says only where they lead. Like the try-on's
// (../tryon/machine.ts), it is tested on its own (test/node/site/booking-flow.test.ts).

import { NO_ANSWERS, type HairAnswers } from "@maneman/web-kit/hair-questions";
import type { OpenWindows, PincodeAnswer } from "../../lib/api.ts";
import { questionsOf, type Booking, type Listing } from "./outcomes.ts";
import type { Step } from "./step.ts";
import type { PersonFields } from "./person.ts";

/** What the form books: the free consultation alone, the consultation and fit in one visit, or their own patch's service. */
export type Plan = OpenWindows["plan"];

/**
 * /book's steps: the first page, which proves the number and asks the pincode
 * (docs/decisions/0363-the-number-proved-and-the-area-first.md), then the visit or the list, and the address.
 */
export const BOOK_STEPS = 3;

/** Which of /book's steps the page is at. */
export function bookStepAt(first: boolean, answer: PincodeAnswer | null, step: Step): number {
  if (first || answer === null) return 1;
  return answer.served && step === "address" ? 3 : 2;
}

export interface Flow {
  readonly view: "arrival" | "booked" | "questions" | "listed";
  readonly step: Step;
  /** On /book, the name and number its first page kept, as it went on to the visit or the list. */
  readonly kept: PersonFields | null;
  /** The served pincode Book went on with for them: Book again for it tells the ads nothing new. */
  readonly keptFor: string | null;
  /** Kept here rather than in the form, so the page's heading follows it and a changed pincode keeps it. */
  readonly plan: Plan;
  readonly booked: Booking | null;
  /** The answers to the booking's questions so far, kept while the visitor goes back to the confirmation. */
  readonly answers: HairAnswers;
  /** They were sent, so the confirmation thanks them and asks no more. */
  readonly answered: boolean;
  /** They did not send, last they were tried: the confirmation and the questions both say so until they are sent again. */
  readonly failed: boolean;
  readonly listed: Listing | null;
}

export type FlowEvent =
  | { readonly type: "kept"; readonly person: PersonFields; readonly answer: PincodeAnswer }
  | { readonly type: "stepped"; readonly step: Step }
  | { readonly type: "planChosen"; readonly plan: Plan }
  | { readonly type: "booked"; readonly booking: Booking }
  /** The booking's questions were opened, filled in, sent, or left for later. */
  | { readonly type: "asked" }
  | { readonly type: "answering"; readonly answers: HairAnswers }
  | { readonly type: "sending" }
  | { readonly type: "answered" }
  | { readonly type: "notSent" }
  | { readonly type: "questionsLeft" }
  | { readonly type: "listed"; readonly listing: Listing }
  /** Back or Forward landed on a step. */
  | { readonly type: "historyMoved"; readonly step: Step }
  /** A reload resumed a step, with the name and number, and what to book, that /book kept in the tab. */
  | { readonly type: "resumed"; readonly step: Step; readonly person: PersonFields | null; readonly plan: Plan };

export const OPENED: Flow = {
  view: "arrival",
  step: "start",
  kept: null,
  keptFor: null,
  plan: "consultation",
  booked: null,
  answers: NO_ANSWERS,
  answered: false,
  failed: false,
  listed: null,
};

/** Whether the history's step is a confirmation this page still holds, which shows again; a reload holds none. */
export function holdsConfirmation(state: Flow, step: Step): boolean {
  if (step === "questions") return state.booked !== null;
  return step === "done" && (state.booked !== null || state.listed !== null);
}

/** What the history's step shows of a confirmation the page holds: its questions while they are to be answered. */
function confirmationAt(state: Flow, step: Step): Flow["view"] {
  if (state.booked === null) return "listed";
  const asks = !state.answered && questionsOf(state.booked.result) !== null;
  return step === "questions" && asks ? "questions" : "booked";
}

export function flow(state: Flow, event: FlowEvent): Flow {
  switch (event.type) {
    case "kept":
      return {
        ...state,
        kept: event.person,
        keptFor: event.answer.served ? event.answer.pincode : null,
        step: "form",
      };
    case "stepped":
      return { ...state, step: event.step };
    case "planChosen":
      return { ...state, plan: event.plan };
    case "booked":
      return {
        ...state,
        view: "booked",
        booked: event.booking,
        listed: null,
        answers: NO_ANSWERS,
        answered: false,
        failed: false,
      };
    case "asked":
      return { ...state, view: "questions" };
    case "answering":
      return { ...state, answers: event.answers };
    case "sending":
      return { ...state, failed: false };
    case "notSent":
      return { ...state, failed: true };
    case "answered":
      return { ...state, answered: true, view: state.view === "questions" ? "booked" : state.view };
    case "questionsLeft":
      return { ...state, view: "booked" };
    case "listed":
      return { ...state, view: "listed", listed: event.listing, booked: null };
    case "historyMoved":
      if (holdsConfirmation(state, event.step)) return { ...state, view: confirmationAt(state, event.step) };
      return {
        ...state,
        view: "arrival",
        step: event.step === "done" || event.step === "questions" ? "form" : event.step,
      };
    case "resumed":
      return { ...state, step: event.step, kept: event.person ?? state.kept, plan: event.plan };
  }
}
