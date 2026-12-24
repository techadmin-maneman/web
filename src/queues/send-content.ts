// A message handed to the provider (./messaging.ts): in the chat with its buttons, where it has them and WhatsApp takes
// them; else as its template. What went is given back in words, for the client's chat to keep.

import { approvedParams, approvedTemplate, canFill, type TemplateForm } from "../config/approved-templates.ts";
import { renderMessage, TEMPLATES } from "../config/message-templates.ts";
import type { ChatLanguage } from "../config/whatsapp-menu.ts";
import type { Dependencies } from "../dependencies.ts";
import { buttonWords } from "../domain/care/automatic-messages.ts";
import type { ButtonsMessage, SendResult } from "../providers/messaging/index.ts";
import type { MessagingSettings } from "../config/settings.ts";
import { inTheirLanguage } from "../domain/messages/message-language.ts";
import { hasStop } from "../domain/messages/template-form.ts";
import { templateToSend } from "../domain/messages/template-rows.ts";
import { wordedForms, wordsStatement } from "../domain/messages/wording-in-force.ts";
import { endWording } from "../domain/messages/wording-gone.ts";
import type { OwnSend } from "../domain/flows/own-sends.ts";
import type { ImageType } from "../lib/image-bytes.ts";
import type { Logger } from "../log.ts";
import type { HindiParams } from "../policy/hindi-messages.ts";
import { isOwnMessage, mayGoAs, type WordedMessage } from "../policy/own-messages.ts";
import { untrueNow, type UntrueNow } from "../policy/time-words.ts";

/**
 * What to send: a template, its params, for the try-on result its image's link, made fresh for each try, and for a
 * reminder or alert the link that stops them.
 */
export interface Sendable {
  readonly template: WordedMessage;
  /** The message ops wrote whose words it goes in; left out for one of the code's. */
  readonly own?: OwnSend;
  readonly params: string[];
  /** What its params say in Hindi, on a message that may go in it (docs/decisions/0377-messages-in-hindi.md). */
  readonly hindi?: HindiParams;
  readonly language?: ChatLanguage;
  /** The template's approved form in that language (src/domain/messages/template-rows.ts); null for one never submitted. */
  readonly form?: TemplateForm | null;
  readonly media?: { readonly url: () => Promise<string>; readonly type: ImageType };
  /**
   * The same news as a message with buttons, its image above them, to someone who wrote to us today; the template goes
   * in its place where the provider sends none, or WhatsApp refuses it.
   */
  readonly inChat?: Pick<ButtonsMessage, "text" | "buttons">;
  readonly stopLink?: string | undefined;
  /** Why it would not be true now, by the times its words might name. */
  readonly untrue?: UntrueNow;
}

export type Content = Sendable | { readonly skip: string };

/** A message in the words the client reads, its buttons by their names: no address one opens, nor a key it carries. */
export interface Said {
  readonly text: string;
  readonly buttons: readonly string[];
}

/** The provider's answer, and what it sent; null where its words are not known. */
interface Handed {
  readonly result: SendResult;
  readonly said: Said | null;
  /** The name WhatsApp knows the template it went as by; null for the message with buttons. */
  readonly templateVersion: string | null;
}

interface Sending {
  readonly db: D1Database;
  readonly deps: Dependencies;
  readonly log: Logger;
  readonly messaging: MessagingSettings;
}

/**
 * A message through MSG91 in the words ops gave it, else its template's version in force, and its reader's language;
 * skipped while WhatsApp has approved neither, or where they name a time that no longer holds. The bridge sends the
 * code's text, in English alone, so it waits for no approval and takes no new words.
 */
export async function inItsTemplate(context: Sending, personId: string, message: Sendable): Promise<Content> {
  const { db, deps, log, messaging } = context;
  if (message.own !== undefined) return inOpsWords(context, personId, message, message.own);
  // One of ops' own is never sent without the message it is of.
  if (isOwnMessage(message.template)) return { skip: "its message is not known" };
  const { name, approved, forms, worded } = await templateToSend(
    { db, alertOnce: deps.alertOnce, log },
    message.template,
    {
      params: message.params,
      picture: message.media !== undefined,
      stopLink: message.stopLink !== undefined,
    },
  );
  const { untrue = {}, ...says } = message;
  const content = { ...says, template: name };
  const inForm = (form: TemplateForm | null, given: Sendable): Content => {
    const why = untrueNow(form?.body ?? TEMPLATES[name], untrue);
    return why === undefined ? { ...given, form } : { skip: why };
  };
  if (messaging.msg91 === null) return inForm(forms.en, content);
  if (worded === null && !approved) return { skip: "template awaits approval" };
  const going = worded ?? forms;
  const inLanguage = await inTheirLanguage(db, personId, content, going.hi !== null);
  return inForm(going[inLanguage.language], inLanguage);
}

/**
 * A message in the words ops wrote for it and no others: skipped while WhatsApp has passed none in both languages, where
 * they are not filed as its kind is or a promotional one has no stop button, and where they say a detail there is
 * nothing for. The bridge sends none, as no word of theirs is the code's.
 */
async function inOpsWords(
  { db, log, messaging }: Sending,
  personId: string,
  message: Sendable,
  { id, kind }: OwnSend,
): Promise<Content> {
  if (messaging.msg91 === null) return { skip: "words ops wrote go through WhatsApp's templates alone" };
  const { results } = await wordsStatement(db, [id]).all();
  const forms = wordedForms(results);
  if (forms === null) return { skip: "WhatsApp has not passed its words" };
  if (typeof forms === "string") {
    log.error("own_message_words_fault", { message: id, fault: forms });
    return { skip: forms };
  }
  const both = Object.values(forms);
  if (!both.every(({ category }) => mayGoAs(kind, category))) return { skip: "its words are filed as another kind" };
  if (kind === "promotional" && !both.every(({ buttons }) => hasStop(buttons))) {
    return { skip: "its words have no stop button" };
  }
  const { untrue = {}, ...unread } = message;
  const { params, language, ...content } = await inTheirLanguage(db, personId, unread, true);
  const form = forms[language];
  // A copy of one of the code's is held to the day its words name, as the first is.
  const why = untrueNow(form.body, untrue);
  if (why !== undefined) return { skip: why };
  const fill = { params, picture: message.media !== undefined, stopLink: message.stopLink !== undefined };
  const says = approvedParams(form, params) ?? [""];
  if (!canFill(form, fill) || says.some((value) => value.trim() === "")) {
    return { skip: "its words say a detail there is nothing for" };
  }
  return { ...content, params, language, form };
}

/**
 * A template as the client reads it, its values filled in: in the form handed over, else the code's, as the provider
 * takes it (src/providers/messaging/msg91.ts).
 */
function templateSaid({ template, params, language, ...content }: Sendable): Said | null {
  const form = content.form ?? approvedTemplate(template, language);
  const text = form === null ? renderMessage(template, params) : bodyOf(form.body, approvedParams(form, params));
  if (text === null) return null;
  return { text, buttons: (form?.buttons ?? []).flatMap((button) => ("label" in button ? [button.label] : [])) };
}

const bodyOf = (body: string, values: readonly string[] | null): string | null =>
  values && body.replace(/\{\{(\d+)\}\}/g, (_match, position: string) => values[Number(position) - 1] ?? "");

/** The message with buttons, where there is one; null where there is none, or it was refused and the template goes. */
async function sendInChat(
  deps: Dependencies,
  to: string,
  { inChat }: Sendable,
  picture: string | undefined,
): Promise<SendResult | null> {
  if (inChat === undefined || deps.messaging.buttons === undefined) return null;
  const result = await deps.messaging.buttons(to, { ...inChat, ...(picture === undefined ? {} : { picture }) });
  const refused = !result.ok && !result.transient && result.bridgeDown !== true && result.unconfirmed !== true;
  return refused ? null : result;
}

/** Whether WhatsApp refused the message as it no longer has its words: those end, where ops gave them. */
async function endedAsGone({ db, log }: Sending, { form }: Sendable, { result }: Handed): Promise<boolean> {
  if (result.ok || result.templateGone === undefined || form === undefined || form === null) return false;
  await endWording(db, { name: form.name, language: form.language, reason: result.templateGone }, log);
  return true;
}

/** Who a message goes to, and what it is about. */
interface Reader {
  readonly personId: string;
  readonly mobileE164: string;
  readonly subjectId: string;
}

/** In SQL, whether the friend a referral's message names to whoever invited them, by its `subject`, was erased. */
export const friendErased = (subject: string): string =>
  `EXISTS (SELECT 1 FROM referral_attributions r JOIN people f ON f.id = r.referred_person_id
     WHERE r.id = ${subject} AND f.erased_at IS NOT NULL)`;

/** Whether the message's reader was erased, or the friend it names. */
const isErased = async (db: D1Database, { personId, subjectId }: Reader): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 FROM people WHERE id = ?1 AND erased_at IS NULL AND NOT ${friendErased("?2")}`)
    .bind(personId, subjectId)
    .first()) === null;

/**
 * Sends the message, and once more where WhatsApp no longer has the words ops gave it: those end, and it goes in the
 * ones before, `composed` afresh in them, unless its reader or the friend it names was erased meanwhile. `content` is
 * the message in its template, as the first try sends it.
 */
export async function sendInItsWords(
  context: Sending,
  reader: Reader,
  composed: Sendable,
  content: Sendable,
): Promise<Handed> {
  const { deps } = context;
  const { personId, mobileE164 } = reader;
  const first = await sendContent(deps, mobileE164, content);
  if (!(await endedAsGone(context, content, first))) return first;
  const before = await inItsTemplate(context, personId, composed);
  if ("skip" in before || before.form?.name === content.form?.name || (await isErased(context.db, reader)))
    return first;
  // WhatsApp refused the message with buttons before it was asked for the template.
  const { inChat: _refused, ...again } = { ...content, ...before };
  const second = await sendContent(deps, mobileE164, again);
  await endedAsGone(context, again, second);
  return second;
}

/** Sends the message. A throw, minting the image's link or sending, is a failure worth trying again. */
export async function sendContent(deps: Dependencies, to: string, content: Sendable): Promise<Handed> {
  try {
    const media =
      content.media === undefined ? undefined : { url: await content.media.url(), type: content.media.type };
    const inChat = await sendInChat(deps, to, content, media?.url);
    if (inChat !== null && content.inChat !== undefined) {
      return {
        result: inChat,
        said: { text: content.inChat.text, buttons: buttonWords(content.inChat) },
        templateVersion: null,
      };
    }
    const result = await deps.messaging.send({
      to,
      template: content.template,
      params: content.params,
      ...(content.language === undefined ? {} : { language: content.language }),
      ...(content.form === undefined || content.form === null ? {} : { form: content.form }),
      ...(media === undefined ? {} : { media }),
      ...(content.stopLink === undefined ? {} : { stopLink: content.stopLink }),
    });
    return { result, said: templateSaid(content), templateVersion: content.form?.name ?? content.template };
  } catch (error) {
    const detail = `threw ${error instanceof Error ? error.name : "error"}`;
    return { result: { ok: false, transient: true, detail }, said: null, templateVersion: null };
  }
}
