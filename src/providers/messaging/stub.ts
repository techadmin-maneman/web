// Messaging's local and test stand-in (./index.ts chooses it).

import { approvedParams } from "../../config/approved-templates.ts";
import { renderWithStopLink } from "../../config/message-templates.ts";
import type { Logger } from "../../log.ts";
import { isOwnMessage } from "../../policy/own-messages.ts";
import type { MessagingProvider } from "./index.ts";

/**
 * Local and test stand-in: sends nothing and logs no number. It renders the text as the bridge would, so a message
 * missing one of its template's params fails here as it would there, and one ops wrote fails without its approved form;
 * otherwise it reports success.
 */
export function createStubMessaging(log: Logger): MessagingProvider {
  return {
    reply: (_to, text) => {
      log.info("messaging_stub_reply", { characters: text.length });
      return Promise.resolve({ ok: true, providerMessageId: `stub-${crypto.randomUUID()}` });
    },
    sendPhoto: (_to, { caption }) => {
      log.info("messaging_stub_photo", { characters: caption.length });
      return Promise.resolve({ ok: true, providerMessageId: `stub-${crypto.randomUUID()}` });
    },
    buttons: (_to, { text, picture, buttons }) => {
      log.info("messaging_stub_buttons", {
        characters: text.length,
        picture: picture !== undefined,
        buttons: buttons.kind === "replies" ? buttons.replies.length : 1,
      });
      return Promise.resolve({ ok: true, providerMessageId: `stub-${crypto.randomUUID()}` });
    },
    send: ({ template, params, form, media, stopLink, wording, appLink }) => {
      const filled = isOwnMessage(template)
        ? form && approvedParams(form, params)
        : renderWithStopLink(template, params, { stopLink, wording, appLink });
      if (filled === undefined || filled === null) {
        return Promise.resolve({ ok: false, transient: false, detail: `template ${template} is missing a param` });
      }
      log.info("messaging_stub_send", {
        template,
        params: params.length,
        media: media !== undefined,
        stop_link: stopLink !== undefined,
      });
      return Promise.resolve({ ok: true, providerMessageId: `stub-${crypto.randomUUID()}` });
    },
    connection: () => Promise.resolve({ open: true }),
  };
}
