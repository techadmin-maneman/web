// The questions before a visit as the app's page and the site's booked page share them
// (packages/web-kit/hair-questions.ts): which are still to be answered, and the answers as they are sent.

import { describe, expect, it } from "vitest";
import { answersSent, HAIR_QUESTION_WORDS, NO_ANSWERS, unanswered } from "../../../packages/web-kit/hair-questions.ts";
import { CLIENT_STAGES, REMEDIES } from "../../../src/policy/hair-profile.ts";

const ALL = { stage: true, remedies: true, skin: true };

describe("which questions are still to be answered", () => {
  it("is each that needs an answer, until it has one", () => {
    expect(unanswered(ALL, NO_ANSWERS)).toEqual({ stage: true, remedies: true });
    expect(unanswered(ALL, { ...NO_ANSWERS, stage: "not_sure" })).toEqual({ stage: false, remedies: true });
    expect(unanswered(ALL, { ...NO_ANSWERS, remedies: ["none"] })).toEqual({ stage: true, remedies: false });
  });

  it("is none that is not asked, nor the words that may be left empty", () => {
    const skinAlone = { stage: false, remedies: false, skin: true };
    expect(unanswered(skinAlone, NO_ANSWERS)).toEqual({ stage: false, remedies: false });
  });
});

describe("the answers as sent", () => {
  it("sends not sure as no stage, and words left empty as none", () => {
    expect(answersSent({ stage: "not_sure", remedies: ["none"], skin: "   " })).toEqual({
      norwood_stage: null,
      remedies: ["none"],
      skin_and_allergies: null,
    });
    expect(answersSent({ stage: "IV", remedies: ["minoxidil", "other"], skin: " Latex एलर्जी 🙂 " })).toEqual({
      norwood_stage: "IV",
      remedies: ["minoxidil", "other"],
      skin_and_allergies: "Latex एलर्जी 🙂",
    });
  });
});

it("has a name for every stage and remedy a client may choose", () => {
  expect(Object.keys(HAIR_QUESTION_WORDS.stages)).toEqual([...CLIENT_STAGES]);
  expect(Object.keys(HAIR_QUESTION_WORDS.remedyNames).sort()).toEqual([...REMEDIES].sort());
});
