// WhatsApp through MSG91's WhatsApp Business Platform, with templates WhatsApp has approved (src/config/approved-templates.ts).
// Only src/providers/messaging/index.ts sends through this module.
//
//   send   POST https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/   header `authkey`
//          { integrated_number, content_type: "template", payload: { messaging_product, type, template } }
//   reply  POST https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/   header `authkey`
//          { integrated_number, recipient_number, content_type: "text", text }: MSG91's "Send Message (once Session
//          Started)", a Care reply in the team's own words, which WhatsApp lets through within 24 hours of the
//          client's last message (docs/decisions/0130-replies-from-the-care-inbox.md). The same fields in the address
//          instead, as one of MSG91's pages shows them, come back HTTP 400.
//   photo  the same address, with { content_type: "image", attachment_url, caption }: "Send Image (once the Session
//          starts)" of the document that page links to, in the same 24 hours. MSG91 reads the picture from the link.
//          One sent to us is read back from the address its webhook gives, which MSG91 keeps for 30 days
//          (docs/decisions/0410-photos-in-the-chat.md).
//   buttons  the same address, with { content_type: "interactive", interactive }: WhatsApp's own message with buttons
//          (docs/decisions/0375-the-whatsapp-menu.md), in the same 24 hours.
//
// A template's variables go as body_1, body_2, …; the try-on's look as header_1; its buttons as button_1, button_2,
// each value added to the address the template was approved with.

import { z } from "zod";
import {
  approvedParams,
  approvedTemplate,
  type ApprovedButton,
  type ApprovedTemplate,
} from "../../config/approved-templates.ts";
import type { Msg91Settings } from "../../config/msg91.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import { CLIENT_PHOTO_BYTES } from "../../policy/chat-photos.ts";
import type { ButtonsMessage, Connection, MessagingProvider, OutboundMessage, PhotoRead, SendResult } from "./index.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";

export const SEND_URL = "https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/";
export const REPLY_URL = "https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/";
const SEND_TIMEOUT_MS = 15_000;
const READ_TIMEOUT_MS = 20_000;

type Component = { readonly type: string; readonly value: string; readonly subtype?: string };

/** The part of a stop link after the site's origin: "stop#token", which the template's button address ends with. */
const pathOf = (link: string): string => link.replace(/^https?:\/\/[^/]+\//, "");

/** A button whole in its template, with nothing for a message to add: the app's and the review's address, and a reply. */
const isFixed = (button: ApprovedButton): button is Extract<ApprovedButton, { kind: "app" | "review" | "reply" }> =>
  button.kind === "app" || button.kind === "review" || button.kind === "reply";

/** What a button's address ends with for this message; null when the message lacks it. */
function buttonValue(button: ApprovedButton, message: OutboundMessage): string | null {
  if (button.kind === "copy_code") return message.params[0] ?? null;
  if (isFixed(button)) return "";
  const link = button.kind === "stop" ? message.stopLink : message.params[button.param - 1];
  return link === undefined ? null : pathOf(link);
}

/** The components a send fills in: the body's variables, then the image and the buttons the template has. */
function componentsOf(
  template: ApprovedTemplate,
  values: readonly string[],
  message: OutboundMessage,
): Record<string, Component> | null {
  const components: Record<string, Component> = {};
  values.forEach((value, index) => {
    components[`body_${String(index + 1)}`] = { type: "text", value };
  });
  if (template.imageHeader) {
    if (message.media === undefined) return null;
    components.header_1 = { type: "image", value: message.media.url };
  }
  for (const [index, button] of template.buttons.entries()) {
    const value = buttonValue(button, message);
    if (value === null) return null;
    if (isFixed(button)) continue;
    components[`button_${String(index + 1)}`] = { subtype: "url", type: "text", value };
  }
  return components;
}

/** A message with buttons, as WhatsApp's API writes one. */
function interactiveOf({ text, picture, buttons }: ButtonsMessage): object {
  const body = { text };
  if (buttons.kind === "link") {
    const parameters = { display_text: buttons.title, url: buttons.url };
    return { type: "cta_url", body, action: { name: "cta_url", parameters } };
  }
  if (buttons.kind === "form") {
    const parameters = {
      flow_message_version: "3",
      flow_id: buttons.formId,
      flow_token: buttons.token,
      flow_cta: buttons.title,
      flow_action: "navigate",
      flow_action_payload: { screen: buttons.screen, data: buttons.data },
    };
    return { type: "flow", body, action: { name: "flow", parameters } };
  }
  return {
    type: "button",
    ...(picture === undefined ? {} : { header: { type: "image", image: { link: picture } } }),
    body,
    action: { buttons: buttons.replies.map((reply) => ({ type: "reply", reply })) },
  };
}

/** The most times a photograph's address may send us on to another. */
const MOST_REDIRECTS = 3;

/**
 * A photograph someone sent us, from the address the webhook gave: our key never goes with it, and one that sends us on
 * is followed over https alone.
 */
async function readPhoto(deps: VendorFetchDependencies, url: string, left = MOST_REDIRECTS): Promise<PhotoRead> {
  const call = { vendor: "msg91", step: "read_photo", timeoutMs: READ_TIMEOUT_MS } as const;
  const response = await vendorFetch(deps, call, url, { redirect: "manual" });
  if (response instanceof VendorUnreachable) return { ok: false, gone: false };
  const onTo = response.headers.get("Location");
  if (response.status >= 300 && response.status < 400 && onTo !== null) {
    const next = URL.parse(onTo, url);
    if (next?.protocol !== "https:" || left === 0) return { ok: false, gone: true };
    return readPhoto(deps, next.href, left - 1);
  }
  if (!response.ok) return { ok: false, gone: response.status === 404 || response.status === 410 };
  try {
    const bytes = await cappedBody(response, CLIENT_PHOTO_BYTES);
    return bytes === null ? { ok: false, gone: true } : { ok: true, bytes };
  } catch {
    return { ok: false, gone: false };
  }
}

export function createMsg91Messaging(settings: Msg91Settings, deps: VendorFetchDependencies): MessagingProvider {
  /** A message in the chat, within WhatsApp's 24 hours. */
  const inChat = async (step: string, to: string, content: object): Promise<SendResult> => {
    const body = {
      integrated_number: settings.integratedNumber,
      recipient_number: to.replace(/\D/g, ""),
      ...content,
    };
    const response = await vendorFetch(
      deps,
      { vendor: "msg91", step, timeoutMs: SEND_TIMEOUT_MS, codeOf: errorCodeIn },
      REPLY_URL,
      {
        method: "POST",
        headers: { authkey: settings.authKey, accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    return resultOf(response);
  };
  return {
    async send(message): Promise<SendResult> {
      const template = approvedTemplate(message.template, message.language);
      const values = template === null ? null : approvedParams(template, message.params);
      const components = template === null || values === null ? null : componentsOf(template, values, message);
      if (template === null || components === null) {
        return { ok: false, transient: false, detail: `template ${message.template} cannot be sent as approved` };
      }
      const body = {
        integrated_number: settings.integratedNumber,
        content_type: "template",
        payload: {
          messaging_product: "whatsapp",
          type: "template",
          template: {
            name: template.name,
            language: { code: template.language, policy: "deterministic" },
            namespace: null,
            to_and_components: [{ to: [message.to.replace(/\D/g, "")], components }],
          },
        },
      };
      const response = await vendorFetch(
        deps,
        { vendor: "msg91", step: "send_template", timeoutMs: SEND_TIMEOUT_MS, codeOf: errorCodeIn },
        SEND_URL,
        {
          method: "POST",
          headers: { authkey: settings.authKey, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      return resultOf(response);
    },

    reply: (to, text) => inChat("send_reply", to, { content_type: "text", text }),

    sendPhoto: (to, { url, caption }) =>
      inChat("send_photo", to, {
        content_type: "image",
        attachment_url: url,
        ...(caption === "" ? {} : { caption }),
      }),

    readPhoto: (url) => readPhoto(deps, url),

    buttons: (to, message) =>
      inChat("send_buttons", to, { content_type: "interactive", interactive: interactiveOf(message) }),

    // WhatsApp lets a reply in the team's own words through only within 24 hours of the client's last message.
    replyWindowHours: 24,

    // Nothing to hold open: a template goes from MSG91's servers, not from a phone kept signed in.
    connection: (): Promise<Connection> => Promise.resolve({ open: true }),
  };
}

/** Nothing said of a send MSG91 may have taken. */
const UNCONFIRMED: SendResult = {
  ok: false,
  transient: false,
  unconfirmed: true,
  detail: "no reply in time: delivery unconfirmed",
};

/** What MSG91's answer to a send means. */
async function resultOf(response: Response | VendorUnreachable): Promise<SendResult> {
  // No answer in time: MSG91 may have taken it, and sending again would send it twice.
  if (response instanceof VendorUnreachable && response.timedOut) return UNCONFIRMED;
  if (response instanceof VendorUnreachable) {
    return { ok: false, transient: true, detail: `unreachable: ${response.reason}` };
  }
  const body = await response.text().catch(() => null);
  // Taken, but its answer stopped short, so sending again may send it twice.
  if (body === null && response.ok) return UNCONFIRMED;
  const reply = jsonOf(body ?? "");
  if (response.ok && Accepted.safeParse(reply).success) return { ok: true, providerMessageId: requestIdOf(reply) };
  return refusal(response.status, reply);
}

/**
 * What a refused send means. A refused key is MSG91's account, not the message, so the message waits; a 429 or a
 * 5xx is worth trying again soon; anything else, such as a template not approved, will not go as it stands.
 */
function refusal(status: number, reply: unknown): SendResult {
  const detail = `HTTP ${String(status)} ${errorCodeIn(reply)}`.trim();
  if (status === 401 || status === 403) return { ok: false, transient: false, bridgeDown: true, detail };
  return { ok: false, transient: status === 429 || status >= 500, detail };
}

/** MSG91 answers HTTP 200 with `hasError` or `status: "fail"` when it refuses a send. */
const Accepted = z.looseObject({ hasError: z.literal(false).optional(), status: z.literal("success").optional() });
/** A template send's answer names its request; a reply's, its message. */
const RequestId = z.looseObject({ request_id: z.string() });
const MessageId = z.looseObject({ data: z.looseObject({ message_uuid: z.string() }) });
const Refused = z.looseObject({ errors: z.unknown().optional(), message: z.string().optional() });

function jsonOf(reply: string): unknown {
  try {
    return JSON.parse(reply);
  } catch {
    return null;
  }
}

const requestIdOf = (reply: unknown): string | null =>
  RequestId.safeParse(reply).data?.request_id ?? MessageId.safeParse(reply).data?.data.message_uuid ?? null;

/** A short code for the log; numbers are masked, since a refusal may echo the recipient. */
function errorCodeIn(reply: unknown): string {
  const refused = Refused.safeParse(reply).data;
  const text = refused?.message ?? (typeof refused?.errors === "string" ? refused.errors : "");
  return text.slice(0, 60).replace(/\d/g, "#");
}
