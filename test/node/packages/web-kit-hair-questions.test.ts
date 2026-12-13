// The questions before a visit as the app's page and the site's booked page share them
// (packages/web-kit/hair-questions.ts): what Send waits for, and the answers as they are sent.

import { describe, expect, it } from "vitest";
import {
  answersSent,
  firstUnanswered,
  HAIR_QUESTION_WORDS,
  NO_ANSWERS,
  waitingFor,
} from "../../../packages/web-kit/hair-questions.ts";
import { CLIENT_STAGES, REMEDIES } from "../../../src/policy/hair-profile.ts";

const ALL = { stage: true, remedies: true, skin: true };
const { waiting } = HAIR_QUESTION_WORDS;

describe("what Send waits for", () => {
  it("waits for each question that needs an answer, the first of them first", () => {
    expect(firstUnanswered(ALL, NO_ANSWERS)).toBe("stage");
    expect(waitingFor(ALL, NO_ANSWERS, waiting)).toBe(waiting.both);
    const staged = { ...NO_ANSWERS, stage: "not_sure" } as const;
    expect(firstUnanswered(ALL, staged)).toBe("remedies");
    expect(waitingFor(ALL, staged, waiting)).toBe(waiting.remedies);
    const tried = { ...NO_ANSWERS, remedies: ["none"] } as const;
    expect(waitingFor(ALL, tried, waiting)).toBe(waiting.stage);
    expect(waitingFor(ALL, { ...staged, ...tried, stage: "not_sure" }, waiting)).toBeNull();
  });

  it("waits for nothing that is not asked", () => {
    expect(waitingFor({ stage: true, remedies: false, skin: false }, NO_ANSWERS, waiting)).toBe(waiting.stage);
    expect(waitingFor({ stage: false, remedies: true, skin: true }, NO_ANSWERS, waiting)).toBe(waiting.remedies);
    expect(firstUnanswered({ stage: false, remedies: false, skin: true }, NO_ANSWERS)).toBeNull();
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
