// A message handed to the provider (./messaging.ts): in the chat with its buttons, where it has them and WhatsApp takes
// them; else as its template. What went is given back in words, for the client's chat to keep.

import { approvedParams, approvedTemplate } from "../config/approved-templates.ts";
import { renderMessage, type TemplateName } from "../config/message-templates.ts";
import type { Dependencies } from "../dependencies.ts";
import { buttonWords } from "../domain/care/automatic-messages.ts";
import type { SendResult } from "../providers/messaging/index.ts";
import type { MessagingSettings } from "../config/settings.ts";
import { inTheirLanguage } from "../domain/messages/message-language.ts";
import { templateToSend } from "../domain/messages/template-rows.ts";
import type { Logger } from "../log.ts";
import type { Content, Sendable } from "./messaging.ts";

/** A message in the words the client reads, its buttons by their names: no address one opens, nor a key it carries. */
export interface Said {
  readonly text: string;
  readonly buttons: readonly string[];
}

/** The provider's answer, and what it sent; null where its words are not known. */
interface Handed {
  readonly result: SendResult;
  readonly said: Said | null;
  /** The template's version it went as; null for the message with buttons. */
  readonly templateVersion: TemplateName | null;
}

/**
 * A message in its template's version in force and, through MSG91, its reader's language; skipped there while WhatsApp
 * has not approved it. The bridge sends plain text, in English alone, so it waits for no approval.
 */
export async function inItsTemplate(
  context: {
    readonly db: D1Database;
    readonly deps: Dependencies;
    readonly log: Logger;
    readonly messaging: MessagingSettings;
  },
  personId: string,
  message: Sendable,
): Promise<Content> {
  const { db, deps, log, messaging } = context;
  const { name, approved, forms } = await templateToSend({ db, alertOnce: deps.alertOnce, log }, message.template, {
    params: message.params,
    picture: message.media !== undefined,
    stopLink: message.stopLink !== undefined,
  });
  const content = { ...message, template: name };
  if (messaging.msg91 === null) return { ...content, form: forms.en };
  if (!approved) return { skip: "template awaits approval" };
  const worded = await inTheirLanguage(db, personId, content, forms.hi !== null);
  return { ...worded, form: forms[worded.language] };
}

/**
 * A template as the client reads it, its values filled in: in the form handed over, else the code's, as the provider
 * takes it (src/providers/messaging/msg91.ts). Null where the bridge sent the Words page's own.
 */
function templateSaid({ template, params, language, wording, ...content }: Sendable): Said | null {
  if (language === undefined && wording?.text !== undefined) return null;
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
      ...(content.wording === undefined ? {} : { wording: content.wording }),
    });
    return { result, said: templateSaid(content), templateVersion: content.template };
  } catch (error) {
    const detail = `threw ${error instanceof Error ? error.name : "error"}`;
    return { result: { ok: false, transient: true, detail }, said: null, templateVersion: null };
  }
}
