// What asks before what is typed in a drawer is lost, given by a drawer that asks to the rows in it: an open row's step
// (./EditableRow.tsx) stands over the drawer, so it asks by the same question and draws it in its own foot.

import { createContext, type ReactNode } from "react";

/** A step open over the drawer: what Leave does by Back, and what gives its box the keyboard again on No. */
export interface Standing {
  readonly close: () => void;
  readonly resume: () => void;
}

export const AskFirst = createContext<{
  /** Does it, once asked where something typed would be lost. */
  readonly leave: (go: () => void) => void;
  /** Says a step stands open, until what it gives back is called: the drawer then leaves the question to it. */
  readonly stands: (step: Standing) => () => void;
  readonly question: ReactNode;
} | null>(null);
