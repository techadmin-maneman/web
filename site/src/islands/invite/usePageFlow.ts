// What both booking pages do around their forms (./Landing.tsx, ./Book.tsx): the flow's state (./flow.ts) moved on by
// the forms, the browser's history and a ?state= preview, the pincode's check, and focus taken to what each step
// opens. Each step the page moves on to is written to the history (./history.ts), so Back returns to the one before.

import { useEffect, useReducer, useRef } from "preact/hooks";
import type { PincodeAnswer } from "../../lib/api.ts";
import { flow, holdsConfirmation, OPENED, type Flow, type Plan } from "./flow.ts";
import { goOnSignedIn } from "../../lib/app-sign-in.ts";
import { questionsOf, type Booking, type Listing } from "./outcomes.ts";
import { currentStep, keepForReload, keepPlan, pushStep } from "./history.ts";
import { PREVIEW_PERSON, usePreview } from "./preview.ts";
import { useBookedQuestions, type GoingBack } from "./useBookedQuestions.ts";
import type { Step } from "./step.ts";
import { usePincode } from "./usePincode.ts";
import type { PersonFields } from "./useTurnstileForm.ts";
import { focusInSight } from "../useInvalidFocus.ts";
import { useStepHistory } from "./useStepHistory.ts";

/** The confirmation's line of its questions, and of their answers once sent, where the focus goes back to from them. */
export const QUESTIONS_LINE = "booked-questions";

/** How far back /book's first step is from each step after it, in the browser's history. */
const BACK_TO_START: Partial<Record<Step, number>> = { form: 1, address: 2 };

/** A confirmation, or its questions, opened at its top with the focus on its heading; back from them, on their line. */
function useFocusOn(
  { view, answered }: Pick<Flow, "view" | "answered">,
  heading: { readonly current: HTMLHeadingElement | null },
): void {
  const shown = useRef(view);
  useEffect(() => {
    const before = shown.current;
    shown.current = view;
    if (view === "arrival") return;
    // At once: the site's smooth scroll would be cut short by the focus, or go on into the next view.
    globalThis.scrollTo({ top: 0, behavior: "instant" });
    const line = before === "questions" ? document.getElementById(QUESTIONS_LINE) : null;
    if (line === null) heading.current?.focus({ preventScroll: true });
    else focusInSight(line, line, "instant");
  }, [view, heading]);

  // Answers that land once the visitor has gone back put their thanks in the line's place, and the focus was on it.
  useEffect(() => {
    if (!answered || document.activeElement !== document.body) return;
    document.getElementById(QUESTIONS_LINE)?.focus({ preventScroll: true });
  }, [answered]);
}

/** `invited` is an invite's page, which asks for everything in one form; /book asks a step at a time. */
export function usePageFlow(invited: boolean, allowStateSwitch: boolean) {
  const [state, dispatch] = useReducer(flow, OPENED);
  const pincode = usePincode();
  const heading = useRef<HTMLHeadingElement>(null);
  // While the form goes back to the visit, where the focus goes there: to its "time", it moves it itself.
  const goingBack: GoingBack = useRef<GoingBack["current"]>(null);

  usePreview(allowStateSwitch, (preview) => {
    if (preview.kind === "answer") {
      pincode.setAnswer(preview.answer);
      dispatch({ type: "resumed", step: "form", person: PREVIEW_PERSON, plan: state.plan });
    }
    if (preview.kind === "booked") {
      dispatch({ type: "booked", booking: preview.booking });
      if (preview.questions !== null) dispatch({ type: preview.questions });
    }
    if (preview.kind === "listed") dispatch({ type: "listed", listing: preview.listing });
  });

  useStepHistory(invited, {
    resumed: ({ entry, person, plan }) => {
      dispatch({ type: "resumed", step: entry.step, person, plan });
      pincode.show(entry.answer);
    },
    moved: (entry) => {
      const confirmation = holdsConfirmation(state, entry.step);
      dispatch({ type: "historyMoved", step: entry.step });
      const focus = goingBack.current;
      goingBack.current = null;
      if (confirmation || focus === "time") return;
      // Back to /book's first page keeps a served pincode's answer, so Book is there again, unless its Change asked
      // for the field (ADR 0363).
      const forField = pincode.backForField();
      if (!invited && entry.step === "start" && !forField && pincode.answer?.served === true) return;
      pincode.show(entry.answer);
    },
  });

  useFocusOn(state, heading);

  const { answer } = pincode;
  const questions = useBookedQuestions(state, dispatch, answer, goingBack);
  return {
    state,
    pincode,
    heading,
    /** /book's first page kept the name and number, and has the pincode's answer: on to the visit or the list. */
    keepPerson: (person: PersonFields, checked: PincodeAnswer) => {
      dispatch({ type: "kept", person, answer: checked });
      keepForReload(person);
      keepPlan(state.plan);
      pushStep("form", checked);
      pincode.reveal();
    },
    /** Back to the name and number, as the browser's Back would go. */
    changePerson: () => {
      // Read from the history, where the pincode's answer writes its own entry (usePincode.ts).
      const back = BACK_TO_START[currentStep()];
      if (back === undefined) dispatch({ type: "stepped", step: "start" });
      else history.go(-back);
    },
    choosePlan: (plan: Plan) => {
      keepPlan(plan);
      dispatch({ type: "planChosen", plan });
    },
    /** On /book, on from the visit to the address. */
    toAddress: () => {
      if (answer === null) return;
      pushStep("address", answer);
      dispatch({ type: "stepped", step: "address" });
    },
    /** On /book, back from the address to the visit, as the browser's Back would go. */
    backToVisit: (focus: "step" | "time") => {
      // A second before the first lands, or one from the visit itself, would go back past it.
      if (goingBack.current !== null || currentStep() !== "address") return;
      goingBack.current = focus;
      history.back();
    },
    // Every booking's number was proved by its code, so it goes on into the app signed in (ADR 0285), unless the page
    // has questions to ask first.
    booked: (booking: Booking) => {
      dispatch({ type: "booked", booking });
      if (questionsOf(booking.result) === null) void goOnSignedIn(booking.mobile);
      keepForReload(null);
      if (answer !== null) pushStep("done", answer);
    },
    /** What the booking asks, opened from its confirmation and left for it. */
    questions,
    listed: (listing: Listing) => {
      dispatch({ type: "listed", listing });
      keepForReload(null);
      if (answer !== null) pushStep("done", answer);
    },
  };
}

export type PageFlow = ReturnType<typeof usePageFlow>;
