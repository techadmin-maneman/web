// A message's words tried on one of the team (docs/decisions/0442-new-wording-goes-to-whatsapp.md): the ones going out
// now, with made-up details, straight to WhatsApp. It is no message of a client's: nothing of it is kept but its audit
// entry, so it is in no chat and in no count of what was sent.

import type { TemplateName } from "../../config/message-templates.ts";
import { onAllowlist, type MessagingSettings } from "../../config/settings.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import type { Logger } from "../../log.ts";
import { isOwnMessage, type WordedMessage } from "../../policy/own-messages.ts";
import type { MessagingProvider } from "../../providers/messaging/index.ts";
import { templateBefore } from "../messages/template-rows.ts";
import { wordedSamplesOf } from "../messages/template-samples.ts";
import { messageWords } from "../messages/wordings.ts";
import { testMobileOf } from "./staff-mobiles.ts";

interface Context {
  readonly db: D1Database;
  readonly messaging: MessagingSettings;
  readonly provider: MessagingProvider;
  readonly log: Logger;
  /** Our site's address, whose /stop a test's stop link opens, with nobody's key on it. */
  readonly origin: string;
}

/** `unconfirmed`: no answer came in time, so it may have gone. */
export type TestOutcome =
  | "sent"
  | "unconfirmed"
  | "conflict"
  | "nobody"
  | "client"
  | "not_passed"
  | "no_language"
  | "off_allowlist"
  | "messages_off"
  | "whatsapp_unavailable";

/**
 * Sends the words going out, as `goingRevision` names the ones read, to the member of staff by their record's mobile
 * alone; what stopped it where it did not go.
 */
export async function sendTest(
  { db, messaging, provider, log, origin }: Context,
  test: {
    readonly message: WordedMessage;
    /** The code's message it was copied from, whose details its words say; null for any other. */
    readonly copiedFrom: TemplateName | null;
    readonly language: ChatLanguage;
    readonly to: string;
    readonly goingRevision: string | null;
  },
): Promise<TestOutcome> {
  const { message, language, to } = test;
  if (!messaging.enabled || messaging.msg91 === null) return "messages_off";
  const found = await testMobileOf(db, to);
  if (typeof found === "string") return found;
  if (!onAllowlist(messaging, found.mobileE164)) return "off_allowlist";
  const { going, goingRevision } = await messageWords(db, message);
  if (goingRevision !== test.goingRevision) return "conflict";
  const isPassed = goingRevision !== null || (!isOwnMessage(message) && (await templateBefore(db, message)).approved);
  if (!isPassed) return "not_passed";
  const form = going[language];
  if (form === null) return "no_language";
  const result = await provider.send({
    to: found.mobileE164,
    template: message,
    params: wordedSamplesOf(test.copiedFrom ?? message, language),
    language,
    form,
    stopLink: `${origin}/stop`,
  });
  if (result.ok) return "sent";
  log.warn("message_test_failed", { template: form.name, detail: result.detail });
  return result.unconfirmed === true ? "unconfirmed" : "whatsapp_unavailable";
}
