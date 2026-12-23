// A message's words as ./message-words.ts tells them to the console, one the app came with or one ops wrote.

import type { Context } from "hono";
import type { ApprovedButton, TemplateForm } from "../../config/approved-templates.ts";
import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import { isKnownTemplate } from "../../config/message-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { listFlows } from "../../domain/flows/flows.ts";
import { flowMessages, hidesALock, type SentBy } from "../../domain/messages/flow-messages.ts";
import { ownMessage, type OwnMessageRow } from "../../domain/messages/own-messages.ts";
import { detailsOf } from "../../domain/messages/template-samples.ts";
import {
  firstHindiOf,
  inParams,
  labelIsLocked,
  LONGEST_LABEL,
  LONGEST_MESSAGE,
  type WordingRefusal,
} from "../../domain/messages/wording-edits.ts";
import { reasonInWords } from "../../domain/messages/wording-reasons.ts";
import { messageWords, neverReached, standingOf, type WordingText } from "../../domain/messages/wordings.ts";
import type { AppEnv } from "../../http/context.ts";
import { isOwnMessage, OWN_DETAILS, withoutBookingLink, type WordedMessage } from "../../policy/own-messages.ts";

type Ops = Context<AppEnv>;

/** The address the words of ops' own messages are kept with, where they say the booking link. */
export const bookingPageOf = (c: Ops): string => `${PUBLIC_ORIGIN[c.var.config.environment]}/book`;

/** A message whose words the console reads and changes. */
export interface Held {
  readonly message: WordedMessage;
  /** What it is, for one ops wrote, about a visit only where every flow that sends it is; null for the app's own. */
  readonly own: OwnMessageRow | null;
  /** The flow and the step that send it; null for one ops wrote that is in no flow yet. */
  readonly sentBy: SentBy | null;
  /** Whether no one may change its words. */
  readonly locked: boolean;
}

/** A message a flow sends, by the step that does, or one ops wrote, in a flow or not; null for any other. */
export async function heldMessage(c: Ops, message: string): Promise<Held | null> {
  if (!isKnownTemplate(message) && !isOwnMessage(message)) return null;
  const [flows, own] = await Promise.all([
    listFlows(c.env.DB, c.var.deps.now(), c.var.log),
    isOwnMessage(message) ? ownMessage(c.env.DB, message) : null,
  ]);
  const sent = flowMessages(flows).get(message);
  if (own === null && (sent === undefined || isOwnMessage(message))) return null;
  const aboutVisit = own?.aboutVisit === true && sent?.aboutVisit !== false;
  return {
    message,
    own: own && { ...own, aboutVisit },
    sentBy: sent ?? null,
    locked: sent?.locked ?? flows.some(hidesALock),
  };
}

/** The field a refusal names, "text.price" or "labels.length". */
export const fieldOf = (why: WordingRefusal): string =>
  why.startsWith("button_") ? why.replace("button_", "labels.") : `text.${why}`;

const buttonsOf = ({ buttons }: TemplateForm) =>
  buttons.map((button: ApprovedButton) => ({
    kind: button.kind,
    label: "label" in button ? button.label : "",
    locked: button.kind === "copy_code" || labelIsLocked(button),
  }));

/** A claimed text may have reached WhatsApp, so it is told as with it; one that never did was not refused by it. */
function statusOf(text: WordingText): Exclude<WordingText["status"], "asked"> | "not_received" {
  if (neverReached(text)) return "not_received";
  return text.status === "asked" ? "with_whatsapp" : text.status;
}

/** Every detail the words of ops' own message may say, by its number. */
const ownDetails = ({ aboutVisit }: OwnMessageRow): number[] =>
  Object.values(OWN_DETAILS).filter((number) => aboutVisit || number !== OWN_DETAILS.visit_day);

export async function asItStands(c: Ops, { message, own, locked }: Held) {
  const { going, goingApproved, goingRevision, before, next } = await messageWords(c.env.DB, message);
  // A copy of one of the app's says that one's details, and is read as that one is.
  const opsOwn = own?.copiedFrom === null ? own : null;
  const wordsOf = (form: TemplateForm) => {
    const text = inParams(form);
    return { text: opsOwn === null ? text : withoutBookingLink(text, bookingPageOf(c)), buttons: buttonsOf(form) };
  };
  const newOf = (text: WordingText | undefined, language: ChatLanguage) =>
    text === undefined
      ? null
      : {
          ...wordsOf(text.form),
          status: statusOf(text),
          reason: reasonInWords(text.reason, language),
          set: text.set,
        };
  const isFirstHindi = going.hi === null && next?.texts.hi === undefined;
  const firstHindi = isFirstHindi ? firstHindiOf(going.en ?? next?.texts.en?.form ?? null) : null;
  const said = [
    going.en,
    going.hi,
    ...(own === null ? [] : [next?.texts.en?.form ?? null, next?.texts.hi?.form ?? null]),
  ];
  return {
    message,
    locked,
    standing: next === null ? null : standingOf(next),
    going: {
      en: going.en === null ? null : wordsOf(going.en),
      hi: going.hi === null ? null : wordsOf(going.hi),
      approved: goingApproved,
      revision: before === null ? null : goingRevision,
    },
    new:
      next === null || next.isUnread
        ? null
        : {
            en: newOf(next.texts.en, "en"),
            hi: newOf(next.texts.hi, "hi"),
            approved: next.approved,
            went_out: next.wentOutAt,
          },
    hindi_buttons: firstHindi === null ? null : buttonsOf(firstHindi),
    details: detailsOf(
      own?.copiedFrom ?? message,
      opsOwn === null ? said : [{ body: "said", takes: ownDetails(opsOwn) }],
    ),
    revision: next?.revision ?? null,
    longest: { text: LONGEST_MESSAGE, label: LONGEST_LABEL },
    submits: c.var.config.settings.messaging.msg91?.submitsWords === true,
  };
}
