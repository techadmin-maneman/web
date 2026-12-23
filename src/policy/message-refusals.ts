// A WhatsApp message WhatsApp refused after the provider took it (docs/decisions/0276-a-message-whatsapp-refuses.md):
// marked failed with WhatsApp's code, which says why, as 131049, its cap on marketing messages to one person. Care
// tell the client another way, except for the messages that offer rather than inform, which stay marketing.

import type { MessageKind } from "../config/message-kinds.ts";

/** What a refused message's `last_error` starts with; WhatsApp's code follows where the report gave one. */
const REFUSED = "refused";

/** WhatsApp's code at the head of MSG91's reason, "131049: This message was not delivered…"; null for none. */
export function refusalCodeOf(reason: string | null | undefined): string | null {
  return /^\s*(\d{3,6})\b/.exec(reason ?? "")?.[1] ?? null;
}

/** The `last_error` a refused message keeps: "refused 131049", or "refused" where no code came. */
export const refusalError = (code: string | null): string => (code === null ? REFUSED : `${REFUSED} ${code}`);

/** How WhatsApp no longer sends a template: it has none by that name, or let it rest or stopped it for poor quality. */
export type TemplateGone = "DELETED" | "PAUSED" | "DISABLED";

/** WhatsApp's codes for a template it no longer sends, as its own states of one. */
const GONE_CODES: Readonly<Partial<Record<string, TemplateGone>>> = {
  "132001": "DELETED",
  "132015": "PAUSED",
  "132016": "DISABLED",
};
/** What a refusal names where the message is at fault, or its number, and not the template. */
const NOT_THE_TEMPLATE = /param|variable|component|button|header|media|image|number|recipient/i;

/** By WhatsApp's code, how a refused message's template is gone; null where it was refused for anything else. */
export const templateGoneBy = (code: string | null): TemplateGone | null =>
  code === null ? null : (GONE_CODES[code] ?? null);

/** The same by what a refusal says: WhatsApp's code, else a sentence on the template and nothing else. */
export function templateGoneIn(said: string): TemplateGone | null {
  const code = /\b13\d{4}\b/.exec(said)?.[0];
  if (code !== undefined) return templateGoneBy(code);
  if (!/template/i.test(said) || NOT_THE_TEMPLATE.test(said)) return null;
  if (/\bpaused\b/i.test(said)) return "PAUSED";
  if (/\bdisabled\b/i.test(said)) return "DISABLED";
  return /\bnot (found|exist|approved)\b/i.test(said) ? "DELETED" : null;
}

/** What a reply's failure starts with where no answer came in time: it may have gone, so it is not to be sent again unseen. */
export const UNCONFIRMED = "unconfirmed";

/** Whether a failed message was refused after it was sent, rather than never sent. */
export const wasRefused = (lastError: string | null): boolean =>
  lastError === REFUSED || (lastError?.startsWith(`${REFUSED} `) ?? false);

/** A refused message's WhatsApp code, null where the report gave none; null in place of it for one not refused. */
export function refusalOf(lastError: string | null): { readonly code: string | null } | null {
  if (lastError === null || !wasRefused(lastError)) return null;
  return { code: lastError === REFUSED ? null : lastError.slice(REFUSED.length + 1) };
}

/**
 * The messages whose refusal Care do not chase: what offers rather than informs (the referral thanks, the launch,
 * the next visit's reminder, the waitlist's word), which stay marketing; the answer to a STOP; a move's word, which
 * Operations already chase as a move the client has not heard of or not answered; a word for the moment, the technician
 * arriving or on the way, which is no use by the time Care could act; and the questions before a visit, which the app and
 * the technician ask too.
 */
export const REFUSALS_NOT_CHASED = [
  "launch_alert",
  "next_service_reminder",
  "friend_fitted",
  "friend_credited",
  "waitlist_confirmation",
  "messages_stopped",
  "visit_moved",
  "move_proposed",
  "arrival_notice",
  "technician_update",
  "hair_questions",
] as const satisfies readonly MessageKind[];

export const REFUSED_MESSAGES_KEYS = ["share", "least"] as const;
/**
 * When a kind of message is refused too often (docs/decisions/0277-alerts-that-come-sooner.md): the share of a day's
 * messages of a kind WhatsApp refused, in per cent, from which Care are told, counted once at least so many were sent.
 * Ops set them in Settings.
 */
export type RefusedMessages = Readonly<Record<(typeof REFUSED_MESSAGES_KEYS)[number], number>>;

export const REFUSED_MESSAGES: RefusedMessages = { share: 20, least: 5 };
