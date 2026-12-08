// The questions before a visit inside WhatsApp as WhatsApp takes a form, Meta's "Flow JSON", made from our words in a
// language (src/config/questions-form.ts; docs/decisions/0385-the-questions-before-a-visit.md). Each question shows only
// where we do not have its answer, and the answers leave the phone for us alone, when Send is pressed.

import { QUESTIONS_WORDS, type QuestionsScreen } from "../../src/config/questions-form.ts";
import { FORM_MARK } from "../../src/config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../src/config/whatsapp-menu.ts";
import { CLIENT_STAGES, REMEDIES, SKIN_AND_ALLERGIES_MAX, type ClientStage } from "../../src/policy/hair-profile.ts";
import { button, FORM_VERSION, screenOf, sends, type Part, type ScreenOf } from "./form-parts.ts";

const screen: ScreenOf<QuestionsScreen> = screenOf;

/**
 * A stage's photograph, as the app's page shows it, in base64. Not sure has a picture too: WhatsApp draws a missing one
 * beside a choice without.
 */
export type PictureOf = (choice: ClientStage | "not_sure") => string;

const ASKED: Part = { type: "boolean", __example__: true };

function questionsScreen(language: ChatLanguage, pictureOf: PictureOf): Part {
  const words = QUESTIONS_WORDS[language];
  const stages = CLIENT_STAGES.map((id) => {
    const { title, description } = words.stageNames[id];
    return { id, title, description, image: pictureOf(id), "alt-text": description };
  });
  const sent = { stage: "${form.stage}", remedies: "${form.remedies}", skin: "${form.skin}" };
  return screen("QUESTIONS", words.title, { data: { ask_stage: ASKED, ask_remedies: ASKED, ask_skin: ASKED } }, [
    {
      type: "RadioButtonsGroup",
      name: "stage",
      label: words.stage,
      "media-size": "large",
      "data-source": [
        ...stages,
        { id: "not_sure", title: words.notSure, image: pictureOf("not_sure"), "alt-text": words.notSure },
      ],
      required: "${data.ask_stage}",
      visible: "${data.ask_stage}",
    },
    {
      type: "CheckboxGroup",
      name: "remedies",
      label: words.remedies,
      "data-source": REMEDIES.map((id) => ({ id, title: words.remedyNames[id] })),
      required: "${data.ask_remedies}",
      visible: "${data.ask_remedies}",
    },
    { type: "TextSubheading", text: words.skin, visible: "${data.ask_skin}" },
    {
      type: "TextArea",
      name: "skin",
      label: words.skinField,
      "max-length": SKIN_AND_ALLERGIES_MAX,
      required: false,
      visible: "${data.ask_skin}",
    },
    button(words.send, sends("answers", sent)),
  ]);
}

function sentScreen(language: ChatLanguage): Part {
  const { sent } = QUESTIONS_WORDS[language];
  return screen("SENT", sent.heading, { terminal: true, success: true, data: {} }, [
    { type: "TextHeading", text: sent.heading },
    { type: "TextBody", text: sent.body },
    button(sent.done, { name: "complete", payload: { [FORM_MARK]: "questions" } }),
  ]);
}

/** The form in a language. */
export const questionsForm = (language: ChatLanguage, pictureOf: PictureOf): Part => ({
  ...FORM_VERSION,
  routing_model: { QUESTIONS: ["SENT"], SENT: [] },
  screens: [questionsScreen(language, pictureOf), sentScreen(language)],
});
