// The page's steps, as an entry in the browser's history holds them (history.ts).

import type { PincodeAnswer } from "../../lib/api.ts";

/**
 * Where the page opens, then the steps after it. The invite's page opens at the pincode field; /book opens at the
 * name and number, whose code opens the pincode on the same page
 * (docs/decisions/0363-the-number-proved-and-the-area-first.md). Then the form the pincode's answer opened, which /book
 * splits into the visit and the address, the confirmation, and the questions it asks
 * (docs/decisions/0395-the-questions-once-booked.md).
 */
export type Step = "start" | "form" | "address" | "done" | "questions";

/** The steps after the page's first, as a history entry names them. */
const ENTRY_STEPS = ["form", "address", "done", "questions"] as const satisfies readonly Step[];

export interface StepEntry {
  readonly step: Step;
  /** The pincode's answer the step was reached with; null before the pincode has one. */
  readonly answer: PincodeAnswer | null;
}

const AT_START: StepEntry = { step: "start", answer: null };

function isPincodeAnswer(value: unknown): value is PincodeAnswer {
  if (typeof value !== "object" || value === null) return false;
  const answer = value as Record<string, unknown>;
  return typeof answer.pincode === "string" && typeof answer.served === "boolean";
}

/** The step a history entry holds. An entry the page did not write is where it opens. */
export function stepOf(state: unknown): StepEntry {
  if (typeof state !== "object" || state === null) return AT_START;
  const entry = state as Record<string, unknown>;
  const step = ENTRY_STEPS.find((each) => each === entry.step);
  if (step === undefined || !isPincodeAnswer(entry.answer)) return AT_START;
  return { step, answer: entry.answer };
}
