// The messages ops write themselves for a flow: what kind one is, the consent and WhatsApp's category that brings, the
// details its words may say, and what its words are held to. None is in the code's templates.

import { addsAddress, isWrittenIn, wordRefusal, type WordRefusal } from "./word-checks.ts";
import type { TemplateName } from "../config/message-templates.ts";
import type { MessagePurpose } from "./consents.ts";

/** What ops say a message is. */
export const OWN_MESSAGE_KINDS = ["visit", "promotional"] as const;
export type OwnMessageKind = (typeof OWN_MESSAGE_KINDS)[number];

/** The consent a kind goes under: ops choose the kind, and never the consent. */
const CONSENTS = {
  visit: "whatsapp_visits",
  promotional: "whatsapp_launches",
} as const satisfies Readonly<Record<OwnMessageKind, MessagePurpose>>;
export const consentOfOwn = (kind: OwnMessageKind): MessagePurpose => CONSENTS[kind];

type OwnCategory = "utility" | "marketing";
/** What we ask WhatsApp to file a kind's words as. */
const CATEGORIES = { visit: "utility", promotional: "marketing" } as const satisfies Record<
  OwnMessageKind,
  OwnCategory
>;
export const categoryOfOwn = (kind: OwnMessageKind): OwnCategory => CATEGORIES[kind];

/** Whether words filed as `category` may go as a message of this kind: promotional ones never under a visit's consent. */
export const mayGoAs = (kind: OwnMessageKind, category: string): boolean => category === CATEGORIES[kind];

/** The ID of a message ops wrote, which a flow's step names it by: no template of the code's begins so. */
export type OwnMessageId = `own_${string}`;
const OWN_ID = /^own_[0-9a-f]{24}$/;
export const isOwnMessage = (template: string): template is OwnMessageId => OWN_ID.test(template);
export const newOwnMessageId = (): OwnMessageId => `own_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;

/** A message whose words ops may give: one of the code's, or one they wrote. */
export type WordedMessage = TemplateName | OwnMessageId;

/** The details the words may say, by their number in them, "{{1}}". */
export const OWN_DETAILS = { first_name: 1, visit_day: 2, booking_link: 3 } as const;
const hole = (detail: keyof typeof OWN_DETAILS): string => `{{${String(OWN_DETAILS[detail])}}}`;

/** Whether the words say a detail. */
export const saysDetail = (text: string, detail: keyof typeof OWN_DETAILS): boolean => text.includes(hole(detail));

/**
 * The words with the booking page's address in them. It is the same for everyone, so WhatsApp is given it as text, and
 * the words may end on it, as they may not on a detail that varies.
 */
export const withBookingLink = (text: string, address: string): string =>
  text.replaceAll(hole("booking_link"), () => address);
/** Words kept with the address, as ops write them. */
export const withoutBookingLink = (text: string, address: string): string =>
  text.replaceAll(address, () => hole("booking_link"));

const HOLES = /\{\{\d+\}\}|\{[a-zA-Z]+\}/g;

export type OwnWordRefusal = WordRefusal | "link" | "language" | "visit_day";

/** Why the words of a message ops write are refused; null where they may be kept. */
export function ownWordRefusal(
  text: string,
  {
    language,
    aboutVisit,
    longest,
  }: { readonly language: "en" | "hi"; readonly aboutVisit: boolean; readonly longest: number },
): OwnWordRefusal | null {
  const known = new Set(Object.values(OWN_DETAILS).map((number) => `{{${String(number)}}}`));
  if ([...text.matchAll(HOLES)].some(([each]) => !known.has(each))) return "holes";
  if (!aboutVisit && saysDetail(text, "visit_day")) return "visit_day";
  if (text.length > longest) return "length";
  // There are no words before these, so they are read beside a text with their details alone, a line for a line.
  const said = withBookingLink(text, "-");
  const bare = said
    .split("\n")
    .map((line) => `- ${(line.match(HOLES) ?? []).join(" ")} -`)
    .join("\n");
  const refused = wordRefusal(said, bare, "message", longest);
  if (refused !== null) return refused;
  if (addsAddress(text, "")) return "link";
  return isWrittenIn(text, language) ? null : "language";
}
