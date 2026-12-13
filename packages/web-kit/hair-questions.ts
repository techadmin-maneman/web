// The questions before a visit, asked the same in the client app (docs/decisions/0385-the-questions-before-a-visit.md)
// and on the site's booked page (docs/decisions/0395-the-questions-once-booked.md): their words, which of them are
// still to be answered, and the answers as they are sent. The stages are named as the site's scale names them.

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

/** Which of the questions asked are still to be answered: the client's own words may be left empty. */
export const unanswered = (asked: HairQuestions, answers: HairAnswers) => ({
  stage: asked.stage && answers.stage === null,
  remedies: asked.remedies && answers.remedies.length === 0,
});

/** The answers as the API takes them: "not sure" as no stage, and words left empty as none. */
export function answersSent({ stage, remedies, skin }: HairAnswers) {
  const typed = skin.trim();
  return {
    norwood_stage: stage === "not_sure" ? null : stage,
    remedies: [...remedies],
    skin_and_allergies: typed === "" ? null : typed,
  };
}
