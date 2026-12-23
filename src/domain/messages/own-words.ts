// What the words of a message ops wrote themselves begin from (src/policy/own-messages.ts): there are none before them
// to compare with, so its kind says how WhatsApp files them and whether they have the stop button.

import { hindiButtons, STOP, type ApprovedButton, type TemplateForm } from "../../config/approved-templates.ts";
import { PUBLIC_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { categoryOfOwn, OWN_DETAILS, type OwnMessageId, type OwnMessageKind } from "../../policy/own-messages.ts";

/** The address the words of ops' own messages are kept with, where they say the booking link. */
export const bookingPageOf = (environment: EnvironmentName): string => `${PUBLIC_ORIGIN[environment]}/book`;

/** What a message ops wrote holds its words to. */
export interface OwnWords {
  readonly kind: OwnMessageKind;
  readonly aboutVisit: boolean;
  /** The address of the booking page, which its words are kept with. */
  readonly bookingPage: string;
}

/** The button that opens the booking page: ops give its label, or leave it out. */
const BOOK: ApprovedButton = { kind: "link", label: "Book a demo", param: OWN_DETAILS.booking_link };

/** The buttons a kind has, as many as ops gave labels for: the stop button is a promotional one's whatever they gave. */
export function ownButtons(kind: OwnMessageKind, labels: number, language: ChatLanguage): ApprovedButton[] {
  const stops = kind === "promotional" ? [STOP] : [];
  const buttons = labels > stops.length ? [BOOK, ...stops] : stops;
  return language === "hi" ? hindiButtons(buttons) : buttons;
}

/** Every label a message's buttons have, by the one ops give its link's: the stop button's is never theirs to give. */
export const ownLabels = (kind: OwnMessageKind, link: string | null, language: ChatLanguage): string[] => [
  ...(link === null ? [] : [link]),
  ...ownButtons(kind, 0, language).flatMap((button) => ("label" in button ? [button.label] : [])),
];

/** A message of ops' own with no words yet. */
export const ownBase = (
  name: OwnMessageId,
  { kind }: OwnWords,
  { language, labels }: { readonly language: ChatLanguage; readonly labels: readonly string[] },
): TemplateForm => ({
  name,
  language,
  category: categoryOfOwn(kind),
  body: "",
  takes: [],
  imageHeader: false,
  buttons: ownButtons(kind, labels.length, language),
});

/** Whether words may go in every flow that sends them: a visit's day is said in none but one about a visit. */
export const mayBeSaid = (
  { en, hi }: Readonly<Record<ChatLanguage, TemplateForm | null>>,
  own: OwnWords | undefined,
): boolean =>
  own === undefined || own.aboutVisit || ![en, hi].some((form) => form?.takes.includes(OWN_DETAILS.visit_day) === true);
