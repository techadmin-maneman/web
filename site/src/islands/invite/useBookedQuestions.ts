// Where the booked page's questions take the visitor (docs/decisions/0395-the-questions-once-booked.md): they open over
// the confirmation as an entry of their own in the browser's history, so Back, the page's or the browser's, returns to
// it, with what was filled in kept for opening them again. Sending them is kept here too, above the page it is pressed
// on, so going back while they send neither loses how it ended nor lets them be sent twice.

import { answersSent, type HairAnswers } from "@maneman/web-kit/hair-questions";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { answerHairQuestions, type PincodeAnswer } from "../../lib/api.ts";
import { clientAppOrigin } from "../../lib/app-link.ts";
import { ENVIRONMENT } from "../../lib/build.ts";
import { useLatest } from "../useLatest.ts";
import type { Flow, FlowEvent } from "./flow.ts";
import { currentStep, pushQuestions } from "./history.ts";
import { questionsOf } from "./outcomes.ts";

/** Where the focus goes on the way back a step, while the page is on it; null while it is not (./usePageFlow.ts). */
export interface GoingBack {
  current: "step" | "time" | null;
}

export function useBookedQuestions(
  state: Flow,
  dispatch: (event: FlowEvent) => void,
  answer: PincodeAnswer | null,
  goingBack: GoingBack,
) {
  const [sending, once] = useOneAtATime();
  const view = useLatest(state.view);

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

  const send = async () => {
    const asked = state.booked === null ? null : questionsOf(state.booked.result);
    if (asked === null) return;
    dispatch({ type: "sending" });
    const sent = await answerHairQuestions({ token: asked.token, ...answersSent(state.answers) });
    if (sent.ok) {
      dispatch({ type: "answered" });
      if (currentStep() === "questions") leave();
      return;
    }
    const app = clientAppOrigin(ENVIRONMENT);
    // A token too old to take them is a page left open for a day, so the app asks them instead.
    const toApp = sent.code === "not_found" && view.current === "questions";
    if (toApp && app !== null) window.location.assign(`${app}/questions`);
    else dispatch({ type: "notSent" });
  };

  return {
    sending,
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
    send: () => {
      void once(send);
    },
  };
}
