// A message's words as ./message-words.ts tells them to the console, one the app came with or one ops wrote.

import type { Context } from "hono";
import type { ApprovedButton, TemplateForm } from "../../config/approved-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import type { HeldMessage } from "../../domain/flows/held-message.ts";
import type { OwnMessageRow } from "../../domain/messages/own-messages.ts";
import { bookingPageOf } from "../../domain/messages/own-words.ts";
import { detailsOf } from "../../domain/messages/template-samples.ts";
import { firstHindiOf, inParams, labelIsLocked } from "../../domain/messages/wording-edits.ts";
import { reasonInWords } from "../../domain/messages/wording-reasons.ts";
import {
  messageWords,
  neverReached,
  standingOf,
  type Forms,
  type WordingText,
} from "../../domain/messages/wordings.ts";
import type { AppEnv } from "../../http/context.ts";
import { LONGEST_LABEL, LONGEST_MESSAGE, OWN_DETAILS, withoutBookingLink } from "../../policy/own-messages.ts";

type Ops = Context<AppEnv>;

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

export async function asItStands(c: Ops, { message, own, locked }: HeldMessage) {
  const { going, goingApproved, goingRevision, history, next } = await messageWords(c.env.DB, message);
  // A copy of one of the app's says that one's details, and is read as that one is.
  const opsOwn = own?.copiedFrom === null ? own : null;
  const bookingPage = bookingPageOf(c.var.config.environment);
  const wordsOf = (form: TemplateForm) => {
    const text = inParams(form);
    return { text: opsOwn === null ? text : withoutBookingLink(text, bookingPage), buttons: buttonsOf(form) };
  };
  const inEach = ({ en, hi }: Forms) => ({
    en: en === null ? null : wordsOf(en),
    hi: hi === null ? null : wordsOf(hi),
  });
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
    going: { ...inEach(going), approved: goingApproved, revision: goingRevision },
    history: history.map(({ forms, approved }) => ({ ...inEach(forms), approved })),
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
