// Where a reload and the browser's Back and Forward take the page, from the steps it wrote to the history (history.ts).

import { useEffect } from "preact/hooks";
import { useLatest } from "../useLatest.ts";
import { onStepChange, resumed, startAtTheStart, takeHanded } from "./history.ts";
import type { StepEntry } from "./step.ts";
import type { PersonFields } from "./useTurnstileForm.ts";

/** What the page does with a step the history gives it. */
export interface StepMoves {
  /** A reload resumed this step, with /book's name and number from this tab's note; null on an invite's page. */
  readonly resumed: (entry: StepEntry, person: PersonFields | null) => void;
  /** Back or Forward landed on this step. */
  readonly moved: (entry: StepEntry) => void;
}

/**
 * A reload resumes the step it was on, with /book's name and number from this tab's note; without them it starts. /book
 * opens at the step a city page's hero form handed it, as a reload would resume it. Back and Forward move between the
 * steps.
 */
export function useStepHistory(invited: boolean, moves: StepMoves): void {
  const latest = useLatest(moves);

  useEffect(() => {
    if (!invited) takeHanded();
    const { entry, person } = resumed();
    // A booking is not kept for a reload, so neither its confirmation nor its questions resume.
    const resumes = entry.step === "form" || entry.step === "address";
    if (!resumes || (!invited && person === null)) {
      startAtTheStart();
      return;
    }
    latest.current.resumed(entry, invited ? null : person);
  }, [invited, latest]);

  useEffect(
    () =>
      onStepChange((entry) => {
        latest.current.moved(entry);
      }),
    [latest],
  );
}
