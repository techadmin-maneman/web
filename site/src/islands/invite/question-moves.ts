// Where the booked page's questions take the visitor (docs/decisions/0395-the-questions-once-booked.md): they open over
// the confirmation as an entry of their own in the browser's history, so Back, the page's or the browser's, returns to
// it, with what was filled in kept for opening them again.

import type { HairAnswers } from "@maneman/web-kit/hair-questions";
import type { PincodeAnswer } from "../../lib/api.ts";
import type { FlowEvent } from "./flow.ts";
import { currentStep, pushQuestions } from "./history.ts";

/** Where the focus goes on the way back a step, while the page is on it; null while it is not (./usePageFlow.ts). */
export interface GoingBack {
  current: "step" | "time" | null;
}

export function questionMoves(
  dispatch: (event: FlowEvent) => void,
  answer: PincodeAnswer | null,
  goingBack: GoingBack,
) {
  /** Back to the confirmation, as the browser's Back would go; a preview wrote no entry to go back from. */
  const leave = () => {
    if (goingBack.current !== null) return;
    if (currentStep() !== "questions") {
      dispatch({ type: "questionsLeft" });
      return;
    }
    goingBack.current = "step";
    history.back();
  };
  return {
    ask: () => {
      // A second tap before the page is drawn would add a second entry to go back through.
      if (currentStep() === "questions") return;
      if (answer !== null) pushQuestions(answer);
      dispatch({ type: "asked" });
    },
    fillIn: (answers: HairAnswers) => {
      dispatch({ type: "answering", answers });
    },
    leave,
    /** Their answers were sent, perhaps once the visitor had gone back to the confirmation. */
    sent: () => {
      dispatch({ type: "answered" });
      if (currentStep() === "questions") leave();
    },
  };
}
