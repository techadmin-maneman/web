// The questions before a visit inside WhatsApp, as WhatsApp is given them (scripts/lib/questions-form.ts), and their words
// (src/config/questions-form.ts), which in English are the app's.

import { readFileSync } from "node:fs";
import { plainSpaces } from "@maneman/web-kit/kept-whole";
import { describe, expect, it } from "vitest";
import { alertWords } from "../../../apps/app/src/content/alerts.ts";
import { questions } from "../../../apps/app/src/content/questions.ts";
import { questionsForm, type PictureOf } from "../../../scripts/lib/questions-form.ts";
import { QUESTIONS_SCREENS, QUESTIONS_WORDS } from "../../../src/config/questions-form.ts";
import { Asked } from "../../../src/domain/whatsapp/questions-form.ts";
import { CLIENT_STAGES, REMEDIES } from "../../../src/policy/hair-profile.ts";
import { formOf, isOneWhatsAppTakes, LONGEST_REFUSAL, sendsWhatIsRead, sentBy, shapeOf } from "./form-file.ts";

const LANGUAGES = ["en", "hi"] as const;
const pictureOf: PictureOf = (choice) =>
  readFileSync(
    choice === "not_sure"
      ? "scripts/lib/not-sure.jpg"
      : `packages/brand/stages/stage-${String(CLIENT_STAGES.indexOf(choice) + 3)}.jpg`,
  ).toString("base64");

interface Choice {
  readonly id: string;
  readonly title: string;
  readonly image?: string;
}

describe.each(LANGUAGES)("the questions WhatsApp is given (%s)", (language) => {
  const words = QUESTIONS_WORDS[language];
  const form = formOf(questionsForm(language, pictureOf));
  const parts = form.screens.flatMap(({ layout }) => layout.children);
  const choicesOf = (name: string) => parts.find((part) => part.name === name)?.["data-source"] as Choice[];
  isOneWhatsAppTakes(form, QUESTIONS_SCREENS);

  it("sends only what our endpoint reads", () => {
    sendsWhatIsRead(form, Asked, { steps: ["answers"], filled: { stage: "V", remedies: ["other"] } });
  });

  it("ends by saying which form is done, and none of the answers, which WhatsApp tells our provider", () => {
    expect(sentBy(form).at(-1)).toEqual({ name: "complete", payload: { mm_form: "questions" } });
  });

  it("offers each stage by a photograph, and Not sure, with no choice left without a picture", () => {
    const stages = choicesOf("stage");
    expect(stages.map(({ id }) => id)).toEqual([...CLIENT_STAGES, "not_sure"]);
    for (const { image } of stages) {
      expect(image?.startsWith("/9j/")).toBe(true);
      expect((image ?? "").length).toBeLessThan(100 * 1024);
    }
  });

  it("offers each remedy", () => {
    expect(choicesOf("remedies").map(({ id }) => id)).toEqual([...REMEDIES]);
  });

  it("keeps its words to what WhatsApp has room for", () => {
    for (const { title } of [...choicesOf("stage"), ...choicesOf("remedies")])
      expect(title.length).toBeLessThanOrEqual(30);
    for (const title of [words.answerHere, words.chat.form, words.chat.app])
      expect(title.length).toBeLessThanOrEqual(20);
    expect(words.noneAlone.length).toBeLessThanOrEqual(LONGEST_REFUSAL);
  });

  it("shows each question only where it is asked, and needs no word of skin or allergies", () => {
    expect(
      parts.filter((part) => "visible" in part).map(({ type, visible, required }) => [type, visible, required]),
    ).toEqual([
      ["RadioButtonsGroup", "${data.ask_stage}", "${data.ask_stage}"],
      ["CheckboxGroup", "${data.ask_remedies}", "${data.ask_remedies}"],
      ["TextBody", "${data.ask_skin}", undefined],
      ["TextArea", "${data.ask_skin}", false],
    ]);
  });
});

it("is the same form in both languages, but for its words", () => {
  expect(shapeOf(questionsForm("hi", pictureOf))).toEqual(shapeOf(questionsForm("en", pictureOf)));
});

it("is in the app's words", () => {
  const words = QUESTIONS_WORDS.en;
  expect(words.stage).toBe(questions.stage);
  for (const stage of CLIENT_STAGES) {
    const { title, description } = words.stageNames[stage];
    expect([title, description]).toEqual([plainSpaces(questions.stageName(stage)), questions.stages[stage]]);
  }
  expect(words.notSure).toBe(questions.notSure);
  expect(words.remedies).toBe(questions.remedies);
  expect(words.remedyNames).toEqual(questions.remedyNames);
  expect(questions.skin).toBe(`${words.skin} (optional)`);
  expect(words.send).toBe(questions.send);
  expect([words.sent.heading, words.sent.body]).toEqual(questions.sent);
  expect(words.sent.done).toBe(questions.done);
});

it("is told of in the app too, where the reminder's alert opens the questions and not the visit", () => {
  const alert = { id: "a", kind: "hair_questions", visit_id: "v1", update: null, at: "", read: false };
  expect(alertWords(alert)).toEqual({
    title: "Your visit is tomorrow",
    line: "A few questions help your technician prepare.",
    to: "/questions",
  });
});
