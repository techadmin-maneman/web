// Our WhatsApp texts as the WhatsApp Business Platform approves them. An approved template numbers its variables
// {{1}}, {{2}}, … in the order they first appear and uses each, where ours share one numbering across every visit
// message ("{{5}} is at your door for your {{2}}"). So each is renumbered here, and a send maps our params onto it.
// A link a text ends with becomes a button, since a template may not end on a variable.

import { HINDI_BUTTONS, HINDI_LINKS, HINDI_TEXTS } from "./hindi-templates.ts";
import { RESULT_TEMPLATE, sendsToApp, TEMPLATES, type TemplateName } from "./message-templates.ts";
import { QUESTIONS_WORDS } from "./questions-form.ts";
import { NEXT_VERSION } from "./template-versions.ts";
import type { ChatLanguage } from "./whatsapp-menu.ts";
import type { WordedMessage } from "../policy/own-messages.ts";

export { AWAITING_APPROVAL, inForce, NEXT_VERSION } from "./template-versions.ts";

/**
 * How WhatsApp prices and polices a template: a login code, a message about something the person has, or one that
 * asks them to do more with us.
 */
type TemplateCategory = "authentication" | "utility" | "marketing";

/**
 * A button under the text. Its address is our site's origin and a suffix each message gives: the path of one of our
 * params (a link to book), or of the message's stop link. A login code's copies the code.
 */
export type ApprovedButton =
  | { readonly kind: "link"; readonly label: string; readonly param: number }
  | { readonly kind: "stop"; readonly label: string }
  /** The client app's own address, the same for every message: the button a message that sends them there has. */
  | { readonly kind: "app"; readonly label: string }
  /** Our Google Business Profile's review link (src/config/reviews.ts), the same for every message. */
  | { readonly kind: "review"; readonly label: string }
  /** A reply: pressed, it sends us its label, which the chat answers (src/domain/whatsapp/questions-in-chat.ts). */
  | { readonly kind: "reply"; readonly label: string }
  | { readonly kind: "copy_code" };

export interface ApprovedTemplate {
  readonly name: TemplateName;
  readonly language: ChatLanguage;
  readonly category: TemplateCategory;
  /** The body as it is submitted, its variables renumbered from 1. Empty for a login code, whose words WhatsApp sets. */
  readonly body: string;
  /** For each of the body's variables in turn, the position of our param it takes: [1, 5, 2] puts {{5}} second. */
  readonly takes: readonly number[];
  /** An image above the body: the try-on's look. */
  readonly imageHeader: boolean;
  readonly buttons: readonly ApprovedButton[];
}

/** A template by the name WhatsApp knows it by, which for words ops gave a message is one the code does not hold. */
export type TemplateForm = Omit<ApprovedTemplate, "name"> & { readonly name: string };

export const STOP: ApprovedButton = { kind: "stop", label: "Stop these messages" };
const APP: ApprovedButton = { kind: "app", label: "Open the Mane Man app" };
const ANSWER_HERE: ApprovedButton = { kind: "reply", label: QUESTIONS_WORDS.en.answerHere };

/**
 * Where the approved form differs from the text the bridge sends: a closing link turned into a button, and the stop
 * line, which the bridge appends, as a button on the templates sent with one (STOP_LINKS).
 */
const DIFFERS: Partial<Record<TemplateName, { readonly text?: string; readonly buttons: readonly ApprovedButton[] }>> =
  {
    tryon_result_v1: {
      text: "Hi {{1}}, here's your new look.\nIt's an illustration. See the real thing at a free consultation.",
      buttons: [{ kind: "link", label: "Book a consultation", param: 2 }],
    },
    launch_alert_v1: {
      text: "Hi {{1}}, Mane Man now comes to {{2}}. Book your free consultation below.",
      buttons: [{ kind: "link", label: "Book a consultation", param: 3 }, STOP],
    },
    tryon_result_v2: {
      text: "Hi {{1}}, here's your new look.\nIt's an illustration. See the real thing at a free demo.",
      buttons: [{ kind: "link", label: "Book a demo", param: 2 }],
    },
    launch_alert_v2: {
      text: "Hi {{1}}, Mane Man now comes to {{2}}. Book your free demo below.",
      buttons: [{ kind: "link", label: "Book a demo", param: 3 }, STOP],
    },
    visit_reminder_v1: { buttons: [STOP] },
    visit_reminder_questions_v1: { buttons: [ANSWER_HERE, APP, STOP] },
    next_visit_due_v1: { buttons: [STOP] },
    credits_expiring_v2: { buttons: [STOP] },
    consultation_soon_v1: { buttons: [STOP] },
    hair_questions_v1: {
      text: "Hi {{1}}, a few questions before tomorrow.\nYour answers help your technician prepare.",
      buttons: [ANSWER_HERE],
    },
    fit_nudge_v1: { buttons: [STOP] },
    fit_last_nudge_v1: { buttons: [STOP] },
    review_request_v1: {
      text: "Hi {{1}}, thank you for choosing Mane Man.\nIf we've earned it, a short Google review helps others find us.",
      buttons: [{ kind: "review", label: "Leave a review" }, STOP],
    },
    referral_nudge_v1: { buttons: [STOP] },
    cohort_consultation_v1: {
      text: "Hi {{1}}, still thinking it over?\nA free consultation at home answers every question. Book a time that suits you below.",
      buttons: [{ kind: "link", label: "Book a consultation", param: 2 }, STOP],
    },
    cohort_consultation_v2: {
      text: "Hi {{1}}, still thinking it over?\nA free demo at home answers every question. Book a time that suits you below.",
      buttons: [{ kind: "link", label: "Book a demo", param: 2 }, STOP],
    },
    cohort_app_v1: { buttons: [STOP] },
    own_patch_welcome_v1: {
      text: "Hi {{1}}, welcome to Mane Man.\nWe service the hair patch you already wear, at your home. Book a time that suits you below.",
      buttons: [{ kind: "link", label: "Book a service", param: 2 }, STOP],
    },
    own_patch_nudge_v1: {
      text: "Hi {{1}}, still thinking it over?\nWe can service your own hair patch at your home. Book a time that suits you below.",
      buttons: [{ kind: "link", label: "Book a service", param: 2 }, STOP],
    },
    own_patch_reminder_v1: { buttons: [STOP] },
    payment_link_v1: {
      text: "Hi {{1}}, here's your payment link.\n{{2}} for your {{3}}. Pay by {{4}} with the button below.",
      buttons: [{ kind: "link", label: "Pay now", param: 5 }],
    },
    advance_link_v1: {
      text: "Hi {{1}}, here's your advance link.\n{{2}} towards your {{3}}, refundable in full until the fit. Pay by {{4}} with the button below.",
      buttons: [{ kind: "link", label: "Pay now", param: 5 }],
    },
  };

/** The templates that ask the client to do more with us, which WhatsApp prices and polices as marketing. */
const MARKETING: ReadonlySet<TemplateName> = new Set([
  "fit_nudge_v1",
  "fit_last_nudge_v1",
  "review_request_v1",
  "referral_nudge_v1",
  "cohort_consultation_v1",
  "cohort_consultation_v2",
  "cohort_app_v1",
  "own_patch_welcome_v1",
  "own_patch_nudge_v1",
]);

/**
 * Never submitted: the stop line is a button, and the answer to STOP and the after-hours answer go as replies while
 * the chat is open.
 */
const NOT_SUBMITTED: ReadonlySet<TemplateName> = new Set([
  "stop_link_v1",
  "app_link_v1",
  "messages_stopped_v1",
  "care_after_hours_v1",
]);

const PARAM = /\{\{(\d+)\}\}/g;

/** Our param positions in the order the text first uses each. */
function positionsIn(text: string): number[] {
  const seen: number[] = [];
  for (const match of text.matchAll(PARAM)) {
    const position = Number(match[1]);
    if (!seen.includes(position)) seen.push(position);
  }
  return seen;
}

/** A text with its variables renumbered from 1, and the position of our param each takes. */
export function renumbered(text: string): Pick<ApprovedTemplate, "body" | "takes"> {
  const takes = positionsIn(text);
  const body = text.replace(PARAM, (_match, position: string) => `{{${String(takes.indexOf(Number(position)) + 1)}}}`);
  return { body, takes };
}

function approved(name: TemplateName): ApprovedTemplate {
  if (name === "login_code_v1") {
    // WhatsApp writes an authentication template's words itself; we give the code, which its button copies.
    const copy: ApprovedButton = { kind: "copy_code" };
    const login = { name, language: "en", category: "authentication", body: "", takes: [1] } as const;
    return { ...login, imageHeader: false, buttons: [copy] };
  }
  const differs = DIFFERS[name];
  const own = differs?.buttons ?? [];
  const toApp = sendsToApp(name) && !own.includes(APP) ? [APP] : [];
  return {
    name,
    language: "en",
    category: MARKETING.has(name) ? "marketing" : "utility",
    ...renumbered(differs?.text ?? TEMPLATES[name]),
    imageHeader: name === RESULT_TEMPLATE || name === NEXT_VERSION[RESULT_TEMPLATE],
    // A message that sends the client to the app has its button, after any of its own that do not place it themselves;
    // a nudge's comes first, as what it asks the client to do.
    buttons: MARKETING.has(name) ? [...toApp, ...own] : [...own, ...toApp],
  };
}

/** Every template to submit for approval in English, in the order TEMPLATES lists them. */
export const APPROVED_TEMPLATES: readonly ApprovedTemplate[] = (Object.keys(TEMPLATES) as TemplateName[])
  .filter((name) => !NOT_SUBMITTED.has(name))
  .map(approved);

/** An English template's buttons with their Hindi labels; one with none keeps its English. */
export const hindiButtons = (buttons: readonly ApprovedButton[]): ApprovedButton[] =>
  buttons.map((button) => {
    if (button.kind === "copy_code" || button.kind === "review") return button;
    const label = button.kind === "link" ? (HINDI_LINKS[button.label] ?? button.label) : HINDI_BUTTONS[button.kind];
    return { ...button, label };
  });

/** An English template's Hindi: the same but for its words. Empty for one with no Hindi text. */
function inHindi(template: ApprovedTemplate): ApprovedTemplate[] {
  const text = HINDI_TEXTS[template.name];
  if (text === undefined) return [];
  return [{ ...template, language: "hi", ...renumbered(text), buttons: hindiButtons(template.buttons) }];
}

/** Every template to submit for approval, by language. */
export const SUBMITTED_TEMPLATES: Readonly<Record<ChatLanguage, readonly ApprovedTemplate[]>> = {
  en: APPROVED_TEMPLATES,
  hi: APPROVED_TEMPLATES.flatMap(inHindi),
};

/** The approved form of a template in a language; null for one never submitted in it, and for a message ops wrote. */
export function approvedTemplate(name: WordedMessage, language: ChatLanguage = "en"): ApprovedTemplate | null {
  return SUBMITTED_TEMPLATES[language].find((template) => template.name === name) ?? null;
}

/** Our params in the approved template's order; null when one it takes is missing. */
export function approvedParams(template: Pick<ApprovedTemplate, "takes">, params: readonly string[]): string[] | null {
  const values = template.takes.map((position) => params[position - 1]);
  return values.every((value): value is string => value !== undefined) ? values : null;
}

/** What a message has to fill a template in with. */
export interface TemplateFill {
  readonly params: readonly string[];
  readonly picture: boolean;
  readonly stopLink: boolean;
}

/** Whether a message has all a template asks for: the params its text and buttons take, its picture and its stop link. */
export function canFill(template: TemplateForm, { params, picture, stopLink }: TemplateFill): boolean {
  if (approvedParams(template, params) === null || (template.imageHeader && !picture)) return false;
  return template.buttons.every((button) => {
    if (button.kind === "link") return params[button.param - 1] !== undefined;
    return button.kind !== "stop" || stopLink;
  });
}
