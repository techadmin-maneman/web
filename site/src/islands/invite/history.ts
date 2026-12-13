// Each step of the page is an entry in the browser's history, at the same address, so Back returns to the step
// before rather than leaving the page and everything typed on it. A reload keeps the entries, and the name and number
// /book's first step kept, or a city page's hero handed on, are this tab's own note, so a reload resumes where it was.

import type { PincodeAnswer } from "../../lib/api.ts";
import { bookingPage, usage } from "../../lib/usage.ts";
import { stepOf, type Step, type StepEntry } from "./step.ts";
import type { PersonFields } from "./person.ts";

/** The tab's note of the name and number, which ends with the tab and goes once the visit is booked. */
const PERSON = "mm_book_person";

/** The tab's note of the step a city page's hero form left the visitor at, which /book opens at once. */
const HANDED = "mm_book_handed";

export function currentStep(): Step {
  return stepOf(history.state).step;
}

/** The questions a booking asks, opened over its confirmation. They are no step of the booking, so none is counted. */
export function pushQuestions(answer: PincodeAnswer): void {
  const entry: StepEntry = { step: "questions", answer };
  history.pushState(entry, "");
}

/** A step the pincode's answer opened. */
export function pushStep(step: Exclude<Step, "start" | "questions">, answer: PincodeAnswer): void {
  const entry: StepEntry = { step, answer };
  history.pushState(entry, "");
  usage({ name: "booking_step", page: bookingPage(), step, served: answer.served });
}

/** A reloaded page with nothing to resume from opens where it always does, so the entry it reloaded says so too. */
export function startAtTheStart(): void {
  if (currentStep() !== "start") history.replaceState(null, "");
}

function isPerson(value: unknown): value is PersonFields {
  if (typeof value !== "object" || value === null) return false;
  const person = value as Record<string, unknown>;
  return typeof person.name === "string" && typeof person.mobile === "string" && person.consent === true;
}

function keptPerson(): PersonFields | null {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(PERSON) ?? "null");
    return isPerson(kept) ? kept : null;
  } catch {
    return null;
  }
}

/** Where a reload resumes: the step the history holds, and the name and number its first step kept. */
export function resumed(): { readonly entry: StepEntry; readonly person: PersonFields | null } {
  return { entry: stepOf(history.state), person: keptPerson() };
}

/** Keeps the name and number for a reload in this tab; null forgets them. */
export function keepForReload(person: PersonFields | null): void {
  try {
    if (person === null) sessionStorage.removeItem(PERSON);
    else sessionStorage.setItem(PERSON, JSON.stringify(person));
  } catch {
    // A browser that keeps nothing starts a reload at the start.
  }
}

/**
 * A city page's hero form, its name and number kept and proved, and its pincode answered
 * (docs/decisions/0364-the-form-in-the-city-hero.md): /book is handed what its own first step would have kept, and
 * opens where that step would have gone on to, the visit or the list.
 */
export function handToBook(person: PersonFields, answer: PincodeAnswer): void {
  keepForReload(person);
  try {
    sessionStorage.setItem(HANDED, JSON.stringify({ step: "form", answer }));
  } catch {
    // Kept nowhere: /book opens at its start, with the number the tab proved.
  }
}

/** The step a hero form handed /book, taken once, as an entry above /book's start, so Back returns to the start. */
export function takeHanded(): void {
  try {
    const handed = stepOf(JSON.parse(sessionStorage.getItem(HANDED) ?? "null"));
    sessionStorage.removeItem(HANDED);
    if (handed.step === "form" && handed.answer !== null) pushStep("form", handed.answer);
  } catch {
    // Nothing was handed.
  }
}

/** Calls `onStep` with each step Back or Forward lands on; returns what stops it. */
export function onStepChange(onStep: (entry: StepEntry) => void): () => void {
  const listener = (event: PopStateEvent) => {
    onStep(stepOf(event.state));
  };
  addEventListener("popstate", listener);
  return () => {
    removeEventListener("popstate", listener);
  };
}
