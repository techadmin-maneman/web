// Each step of the page is an entry in the browser's history, at the same address, so Back returns to the step
// before rather than leaving the page and everything typed on it. A reload keeps the entries, and the name and number
// /book's first step kept, or a city page's hero handed on, and what was chosen to book, are this tab's own notes, so a
// reload resumes where it was, as Back from Razorpay's page may be (./usePayLink.ts).

import type { PincodeAnswer } from "../../lib/api.ts";
import { bookingPage, usage } from "../../lib/usage.ts";
import type { Plan } from "./flow.ts";
import { stepOf, type Step, type StepEntry } from "./step.ts";
import type { PersonFields } from "./person.ts";

/** The tab's note of the name and number, which ends with the tab and goes once the visit is booked. */
const PERSON = "mm_book_person";

/** The tab's note of what was chosen to book, which goes with the name and number. */
const PLAN = "mm_book_plan";

/** The tab's note of the start whose payment link they were sent on to, which goes with the name and number. */
const LINK = "mm_book_link";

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

function keptPlan(): Plan {
  try {
    const plan = sessionStorage.getItem(PLAN);
    return plan === "one_visit" || plan === "own_patch" ? plan : "consultation";
  } catch {
    return "consultation";
  }
}

/** What a reload resumes. */
export interface Resumed {
  /** The step the history holds. */
  readonly entry: StepEntry;
  /** The name and number /book's first step kept. */
  readonly person: PersonFields | null;
  readonly plan: Plan;
}

export const resumed = (): Resumed => ({ entry: stepOf(history.state), person: keptPerson(), plan: keptPlan() });

/** Keeps what was chosen to book for a reload in this tab. */
export function keepPlan(plan: Plan): void {
  try {
    sessionStorage.setItem(PLAN, plan);
  } catch {
    // A browser that keeps nothing resumes at the consultation.
  }
}

/** Keeps the start whose payment link they are sent on to, for when they come back without paying. */
export function keepLink(start: string): void {
  try {
    sessionStorage.setItem(LINK, start);
  } catch {
    // A browser that keeps nothing says nothing of the link.
  }
}

/** The start whose payment link this tab was sent on to; null for none. */
export function keptLink(): string | null {
  try {
    return sessionStorage.getItem(LINK);
  } catch {
    return null;
  }
}

/** Keeps the name and number for a reload in this tab; null forgets them, and what was chosen to book. */
export function keepForReload(person: PersonFields | null): void {
  try {
    if (person === null) for (const note of [PERSON, PLAN, LINK]) sessionStorage.removeItem(note);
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
  keepPlan("consultation");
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
