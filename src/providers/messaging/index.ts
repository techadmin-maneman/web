// WhatsApp messaging, behind an interface: Evolution's bridge or MSG91. Its callers are the messaging
// consumer, the login codes and the word that an account is deleted
// (src/queues/messaging.ts); none of them knows which BSP is behind it.

import type { Wording } from "../../config/message-templates.ts";
import type { TemplateForm } from "../../config/approved-templates.ts";
import type { WordedMessage } from "../../policy/own-messages.ts";
import type { ImageType } from "../../lib/image-bytes.ts";
import type { Logger } from "../../log.ts";
import type { TemplateGone } from "../../policy/message-refusals.ts";
import { createEvolutionMessaging } from "./evolution.ts";
import { createMsg91Messaging } from "./msg91.ts";
import { createStubMessaging } from "./stub.ts";
import type { MessagingSettings } from "../../config/settings.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";

export type SendResult =
  | { readonly ok: true; readonly providerMessageId: string | null }
  | {
      readonly ok: false;
      /** An unreachable bridge, a 5xx or a 429: worth trying again soon. */
      readonly transient: boolean;
      /**
       * The bridge itself cannot send anything: no such instance, a refused key, or its WhatsApp session closed.
       * The message is not at fault, so it waits for the bridge rather than failing.
       */
      readonly bridgeDown?: boolean;
      /** No answer came in time, so it may have gone: nothing else is sent in its place. */
      readonly unconfirmed?: boolean;
      /** WhatsApp no longer sends the template it was to go as, and how; left out for any other refusal. */
      readonly templateGone?: TemplateGone;
      /** The provider's status and code. Never the number or the message. */
      readonly detail: string;
    };

/**
 * A photograph someone sent us, read from the provider. `gone` where it never will be had: the provider says it has
 * none, or it is larger than WhatsApp sends.
 */
export type PhotoRead =
  { readonly ok: true; readonly bytes: Uint8Array } | { readonly ok: false; readonly gone: boolean };

export interface OutboundMessage {
  /** The recipient, as E.164. */
  readonly to: string;
  /** A template in src/config/message-templates.ts, or a message ops wrote, which goes in its `form` alone. */
  readonly template: WordedMessage;
  /** The template's {{1}}, {{2}}, …, in order. */
  readonly params: readonly string[];
  /** The language it goes in, English where left out. MSG91 alone sends Hindi: the bridge has the English words only. */
  readonly language?: ChatLanguage;
  /** The template as WhatsApp approved it in that language, from the database; the code's where left out. */
  readonly form?: TemplateForm;
  /** An image to send with the text: a publicly reachable link to it, and its type. */
  readonly media?: { readonly url: string; readonly type: ImageType };
  /** The link that stops messages of this kind, which the text ends with. */
  readonly stopLink?: string;
  /** The client app's address, which a message that sends the client there ends with. */
  readonly appLink?: string;
  /**
   * The words the Words page set for the text and its stop line. The bridge sends plain text, so they go at once;
   * MSG91 sends only templates WhatsApp approved, by name, so it keeps the code's until one is approved.
   */
  readonly wording?: Wording;
}

/**
 * A message with buttons, to someone who wrote to us (docs/decisions/0375-the-whatsapp-menu.md): up to three they press
 * to answer, with a picture above the words where it has one; or one that opens a page, or a form inside WhatsApp
 * (docs/decisions/0376-booking-inside-whatsapp.md).
 */
export interface ButtonsMessage {
  readonly text: string;
  /** A publicly reachable link to a picture. */
  readonly picture?: string;
  readonly buttons:
    | { readonly kind: "replies"; readonly replies: readonly { readonly id: string; readonly title: string }[] }
    | { readonly kind: "link"; readonly title: string; readonly url: string }
    | {
        readonly kind: "form";
        readonly title: string;
        /** The form WhatsApp holds, and the token it gives back with everything pressed in it. */
        readonly formId: string;
        readonly token: string;
        /** The screen it opens on, and what that fills in. */
        readonly screen: string;
        readonly data: Readonly<Record<string, unknown>>;
      };
}

/** Why the bridge cannot reach WhatsApp. Each has its own fix (src/scheduled/whatsapp-bridge.ts). */
export type BridgeFault = "no_instance" | "key_refused" | "logged_out" | "unreachable";

/** Whether the provider can reach WhatsApp now; if not, why, and what it said. */
export type Connection =
  { readonly open: true } | { readonly open: false; readonly fault: BridgeFault; readonly detail: string };

export interface MessagingProvider {
  send(message: OutboundMessage): Promise<SendResult>;
  /**
   * A Care reply in the team's own words, to a client who wrote to us (docs/decisions/0130-replies-from-the-care-inbox.md).
   * The bridge sends it as plain text; MSG91 as its session message.
   */
  reply?(to: string, text: string): Promise<SendResult>;
  /** A photograph, by a publicly reachable link to it, in the same window as a reply. Left out where it sends none. */
  sendPhoto?(to: string, photo: { readonly url: string; readonly caption: string }): Promise<SendResult>;
  /** A photograph someone sent us, from where the provider holds it. Left out where the provider gives none. */
  readPhoto?(url: string): Promise<PhotoRead>;
  /** A message with buttons, in the same window as a reply. Left out where the provider sends none. */
  buttons?(to: string, message: ButtonsMessage): Promise<SendResult>;
  /**
   * How long after the client's last message a reply may still go, in hours: WhatsApp's own window, where the provider
   * is held to it. Left out, any time.
   */
  readonly replyWindowHours?: number;
  /** Read only: nothing is sent. Every login code goes this way, so the cron asks (src/scheduled/whatsapp-bridge.ts). */
  connection(): Promise<Connection>;
}

/** Whoever MESSAGING_PROVIDER names: Evolution's bridge, MSG91, or the stub. */
export function createMessagingProvider(
  settings: Pick<MessagingSettings, "evolution" | "msg91">,
  deps: { fetch: typeof fetch; log: Logger },
): MessagingProvider {
  if (settings.msg91 !== null) return createMsg91Messaging(settings.msg91, deps);
  if (settings.evolution !== null) return createEvolutionMessaging(settings.evolution, deps);
  return createStubMessaging(deps.log);
}
