// The questions before a visit inside WhatsApp, in English and Hindi (docs/decisions/0385-the-questions-before-a-visit.md):
// what Answer here is answered with, the form's words, and the form WhatsApp holds of it in each environment.
// scripts/ops/whatsapp-forms.ts gives WhatsApp the form made from these words (scripts/lib/questions-form.ts). The
// English is the app's own.

import type { EnvironmentName } from "./environments.ts";
import type { ChatLanguage } from "./whatsapp-menu.ts";

/** The form's screens: the questions, and that the answers are with us. */
export const QUESTIONS_SCREENS = ["QUESTIONS", "SENT"] as const;
export type QuestionsScreen = (typeof QUESTIONS_SCREENS)[number];

/** The form WhatsApp holds, by its ID; null until one is published, and Answer here opens the app's page instead. */
export const QUESTIONS_FORMS: Readonly<Record<EnvironmentName, Readonly<Record<ChatLanguage, string>> | null>> = {
  local: null,
  staging: { en: "1151303781142628", hi: "3568527196658363" },
  production: { en: "2601426986934971", hi: "1184202423993559" },
};

/** The stages and the remedies of src/policy/hair-profile.ts. */
type Stage = "III" | "IV" | "V" | "VI" | "VII";
type Remedy = "none" | "minoxidil" | "finasteride" | "transplant" | "other_systems" | "other";

interface QuestionsWords {
  /** The message's button, which sends us its words when pressed. */
  readonly answerHere: string;
  /** In the chat once it is pressed, and the button to the form, or to the app's page where there is none. */
  readonly chat: {
    readonly text: string;
    readonly form: string;
    readonly app: string;
    /** Pressed once there is nothing left to ask. */
    readonly nothingLeft: string;
  };
  readonly title: string;
  readonly stage: string;
  readonly stageNames: Readonly<Record<Stage, { readonly title: string; readonly description: string }>>;
  readonly notSure: string;
  readonly remedies: string;
  readonly remedyNames: Readonly<Record<Remedy, string>>;
  /** None chosen with a remedy. */
  readonly noneAlone: string;
  readonly skin: string;
  /** The text box beneath it, which may be left empty. */
  readonly skinField: string;
  readonly send: string;
  readonly sent: { readonly heading: string; readonly body: string; readonly done: string };
}

export const QUESTIONS_WORDS: Readonly<Record<ChatLanguage, QuestionsWords>> = {
  en: {
    answerHere: "Answer here",
    chat: {
      text: "A few questions, so your technician can prepare.",
      form: "Answer",
      app: "Answer in the app",
      nothingLeft: "Thank you. We have all we need.",
    },
    title: "A few questions",
    stage: "Choose your stage",
    stageNames: {
      III: { title: "Stage III", description: "A clear M" },
      IV: { title: "Stage IV", description: "Front and crown" },
      V: { title: "Stage V", description: "The bridge narrows" },
      VI: { title: "Stage VI", description: "The bridge is gone" },
      VII: { title: "Stage VII", description: "A rim only" },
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
    noneAlone: "Choose None on its own, or the remedies you’ve tried.",
    skin: "Skin conditions and allergies",
    skinField: "If you have any",
    send: "Send",
    sent: { heading: "Thank you", body: "Your technician will have your answers.", done: "Done" },
  },
  hi: {
    answerHere: "यहीं जवाब दें",
    chat: {
      text: "कुछ सवाल, ताकि टेक्नीशियन तैयारी कर सकें।",
      form: "जवाब दें",
      app: "ऐप में जवाब दें",
      nothingLeft: "धन्यवाद। हमारे पास सारी जानकारी है।",
    },
    title: "कुछ सवाल",
    stage: "अपनी स्टेज चुनें",
    stageNames: {
      III: { title: "स्टेज III", description: "साफ़ M का आकार" },
      IV: { title: "स्टेज IV", description: "आगे और सिर के ऊपर" },
      V: { title: "स्टेज V", description: "बीच के बाल कम हो रहे हैं" },
      VI: { title: "स्टेज VI", description: "बीच के बाल नहीं हैं" },
      VII: { title: "स्टेज VII", description: "सिर्फ़ किनारों पर बाल" },
    },
    notSure: "पता नहीं",
    remedies: "अब तक के इलाज",
    remedyNames: {
      none: "कोई नहीं",
      minoxidil: "मिनोक्सिडिल",
      finasteride: "फ़िनास्टेराइड",
      transplant: "ट्रांसप्लांट",
      other_systems: "दूसरे हेयर पैच",
      other: "कुछ और",
    },
    noneAlone: "या तो सिर्फ़ “कोई नहीं” चुनें, या जो इलाज किए हैं।",
    skin: "त्वचा की समस्या और एलर्जी",
    skinField: "अगर हो तो लिखें",
    send: "भेजें",
    sent: { heading: "धन्यवाद", body: "आपके जवाब टेक्नीशियन तक पहुंच जाएंगे।", done: "ठीक है" },
  },
};
