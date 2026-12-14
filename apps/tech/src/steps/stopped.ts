// What a step being put right says at its head (./StepFrame.tsx, ./CannotService.tsx): that ops could not take it, and
// what to correct; or, where the API kept failing it at its end, that it never reached us and goes again as it was.

import { visit, whatStopped } from "../content.ts";
import { STUCK, type Queued } from "../store/outbox.ts";

export interface Stopped {
  readonly title: string;
  readonly said: string;
}

/** `said` is what the step says of a refusal; null with nothing to put right. */
export function stoppedOf(refused: Queued | null, said: string): Stopped | null {
  if (refused === null) return null;
  return refused.note === STUCK ? { title: visit.unsent, said: whatStopped(refused) } : { title: visit.refused, said };
}
