// The questions before a visit, asked the same in the client app (docs/decisions/0385-the-questions-before-a-visit.md)
// and on the site's booked page (docs/decisions/0395-the-questions-once-booked.md): their words, what is still to be
// answered, and the answers as they are sent. The stages are named as the site's scale names them.

import type { ClientStage, HairQuestions, Remedy } from "@rules/policy/hair-profile.ts";
import { keptWhole } from "./kept-whole.ts";

export const HAIR_QUESTION_WORDS = {
  title: "A few questions",
  /** The line that opens them. */
  row: "Answer a few questions",
  rowMeta: "They help your technician prepare",
  stage: "Choose your stage",
  stageName: (numeral: string) => keptWhole(`Stage ${numeral}`),
  stages: {
    III: "A clear M",
    IV: "Front and crown",
    V: "The bridge narrows",
    VI: "The bridge is gone",
    VII: "A rim only",
  },
  notSure: "Not sure",
  remedies: "Remedies tried",
  remedyNames: {
    none: "None",
    minoxidil: "Minoxidil",
    finasteride: "Finasteride",
    transplant: "Transplant",
    other_systems: "Other hair patches",
    other: "Other",
  },
  skin: "Skin conditions and allergies (optional)",
  /** What Send waits for. */
  waiting: {
    both: "Choose your stage, and what you’ve tried.",
    stage: "Choose your stage first.",
    remedies: "Choose any remedies, or None.",
  },
  send: "Send",
  sending: "Sending…",
  failed: "That didn’t send. Try again.",
} as const;

/** The words the questions are drawn with, which each surface gives as its own. */
export interface HairQuestionWords {
  readonly stage: string;
  readonly stageName: (numeral: string) => string;
  readonly stages: Readonly<Record<ClientStage, string>>;
  readonly notSure: string;
  readonly remedies: string;
  readonly remedyNames: Readonly<Record<Remedy, string>>;
  readonly skin: string;
}

/** The stage chosen, or that they are not sure; null before either. */
export type StageChoice = ClientStage | "not_sure" | null;

/** The answers as chosen and typed. */
export interface HairAnswers {
  readonly stage: StageChoice;
  readonly remedies: readonly Remedy[];
  readonly skin: string;
}

export const NO_ANSWERS: HairAnswers = { stage: null, remedies: [], skin: "" };

/** The first question asked and not answered; null once all that need an answer have one. */
export function firstUnanswered(asked: HairQuestions, answers: HairAnswers): "stage" | "remedies" | null {
  if (asked.stage && answers.stage === null) return "stage";
  return asked.remedies && answers.remedies.length === 0 ? "remedies" : null;
}

/** What Send waits for, in words; null once it may send. */
export function waitingFor(
  asked: HairQuestions,
  answers: HairAnswers,
  words: Readonly<Record<"both" | "stage" | "remedies", string>>,
): string | null {
  const first = firstUnanswered(asked, answers);
  if (first !== "stage") return first === null ? null : words.remedies;
  return asked.remedies && answers.remedies.length === 0 ? words.both : words.stage;
}

/** The answers as the API takes them: "not sure" as no stage, and words left empty as none. */
export function answersSent({ stage, remedies, skin }: HairAnswers) {
  const typed = skin.trim();
  return {
    norwood_stage: stage === "not_sure" ? null : stage,
    remedies: [...remedies],
    skin_and_allergies: typed === "" ? null : typed,
  };
}
