// POST /api/hooks/msg91: what MSG91's WhatsApp webhook reports on the number we send from
// (docs/decisions/0114-whatsapp-business-platform-through-msg91.md, 0197-one-inbound-port.md), read as its webhook
// documents it ("How to receive WhatsApp delivery reports via webhook (new)", msg91.com/help): an outbound report
// (`direction` "1") whose `eventName` is delivered or read is a receipt for the message its `requestId` names, as our
// send answered, and one that is failed is WhatsApp refusing it, with its code at the head of `reason`
// (docs/decisions/0276-a-message-whatsapp-refuses.md); an inbound message (`direction` "0") from `customerNumber`, named
// `customerName`, carries its words in `text`, or in the stringified JSON of `content`, `button` (a quick reply, STOP
// among them) or `messages`; a button of the WhatsApp menu comes as WhatsApp's `interactive` reply
// (docs/decisions/0375-the-whatsapp-menu.md). A photo, a voice note or another file is filed as a line that says it
// came, with its caption (docs/decisions/0381-a-photo-sent-in-the-chat.md), and a photo is copied from MSG91's address for
// it (docs/decisions/0410-photos-in-the-chat.md). Both go to the inbound port every provider
// feeds (src/domain/messages/inbound.ts).
//
// Staging has no number of its own, so production hands what the test phones send to staging's hook
// (src/http/staging-hand-off.ts).
//
// MSG91 posts one event a request, or a list. Our secret, MSG91_WEBHOOK_TOKEN, comes as the header
// "Authorization: Bearer <token>" (the webhook's headers in MSG91), out of every URL a proxy logs; the body names the
// chat, so the logger never writes it.

import { FORM_MARK } from "../../config/whatsapp-forms.ts";
import { MSG91_FILE_HOSTS } from "../../config/msg91.ts";
import { webhookRefused, webhookTaken } from "../../domain/platform/hook-alerts.ts";
import { createRoute, z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { bearerToken, inboundContext } from "../../http/inbound-context.ts";
import { handToStaging } from "../../http/staging-hand-off.ts";
import { secretsMatch } from "../../lib/hash.ts";
import { takeInbound, type Inbound } from "../../domain/messages/inbound.ts";
import { isStopReply } from "../../policy/consents.ts";
import { PHOTO_LINE } from "../../policy/chat-photos.ts";
import { refusalCodeOf } from "../../policy/message-refusals.ts";

// Loose on purpose: whatever else MSG91 sends is ignored, not refused, so MSG91 does not retry it.
const EventSchema = z.looseObject({
  direction: z.union([z.string(), z.number()]).optional(),
  eventName: z.string().optional(),
  customerNumber: z.string().optional(),
  customerName: z.unknown().optional(),
  requestId: z.string().optional(),
  uuid: z.string().optional(),
  reason: z.string().nullish(),
  text: z.string().nullish(),
  content: z.string().nullish(),
  button: z.string().nullish(),
  messages: z.string().nullish(),
  interactive: z.unknown().optional(),
  url: z.string().nullish(),
});
type Msg91Event = z.infer<typeof EventSchema>;
const BodySchema = z.union([EventSchema, z.array(EventSchema)]);

const Words = z.looseObject({ text: z.string().optional(), payload: z.string().optional() });
const Sent = z.array(
  z.looseObject({
    id: z.string().optional(),
    text: z.looseObject({ body: z.string().optional() }).optional(),
    button: Words.optional(),
    interactive: z.unknown().optional(),
  }),
);

/** A button pressed, as WhatsApp reports it: the ID we gave it, and its words. */
const Button = z.looseObject({ id: z.string().max(256), title: z.string().max(100).optional() });
const Interactive = z.looseObject({ button_reply: Button });

/**
 * A chat begun from a click-to-WhatsApp ad: Meta's referral on its first message (ADR 0288), read apart from the
 * message, so one that will not parse is dropped and never the words, a STOP among them.
 */
const Referral = z.looseObject({
  ctwa_clid: z.string().max(500).optional(),
  source_id: z.string().max(200).optional(),
  source_url: z.string().max(500).optional(),
});

/** A field MSG91 sends as JSON in a string, parsed; undefined when it is not there or not JSON. */
function parsedJson(text: string | null | undefined): unknown {
  if (text === null || text === undefined || text === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The first message of an event's list, as WhatsApp itself reported it. */
const firstSent = (event: Msg91Event) => Sent.safeParse(parsedJson(event.messages)).data?.[0];

/** The button of ours they pressed, wherever the event carries it; undefined for anything else. */
function pressedIn(event: Msg91Event): z.infer<typeof Button> | undefined {
  return [event.interactive, event.content, firstSent(event)?.interactive]
    .map((field) => Interactive.safeParse(typeof field === "string" ? parsedJson(field) : field).data?.button_reply)
    .find((button) => button !== undefined);
}

/** What the person wrote, or the quick reply they pressed: its payload, so a STOP button stops. */
function wordsOf(event: Msg91Event): string | undefined {
  if (typeof event.text === "string" && event.text !== "") return event.text;
  const content = Words.safeParse(parsedJson(event.content)).data;
  const button = Words.safeParse(parsedJson(event.button)).data;
  const first = firstSent(event);
  const pressed = pressedIn(event);
  return (
    content?.text ??
    button?.payload ??
    button?.text ??
    first?.text?.body ??
    first?.button?.payload ??
    pressed?.title ??
    pressed?.id
  );
}

/** What Care read where someone sent a file, by WhatsApp's name for its kind. A sticker or a reaction is left out. */
const FILE_LINES: ReadonlyMap<unknown, string> = new Map([
  ["image", PHOTO_LINE],
  ["video", "Sent a video"],
  ["audio", "Sent a voice note"],
  ["document", "Sent a document"],
  ["location", "Sent a location"],
  ["contacts", "Sent a contact"],
]);

const Captioned = z.looseObject({ caption: z.string().min(1) });

/** WhatsApp's name for the kind of file they sent, or of message. */
const kindOf = (event: Msg91Event): unknown => firstSent(event)?.type ?? event.contentType;

const Attached = z.looseObject({ attachment_url: z.string() });

/** The address MSG91 gives for the photo they sent: `url` on the event, or `attachment_url` within it. */
function photoAddress(event: Msg91Event): URL | null {
  if (kindOf(event) !== "image") return null;
  const within = Attached.safeParse(parsedJson(event.content)).data?.attachment_url;
  return URL.parse([event.url, within].find((given) => given !== undefined && given !== null && given !== "") ?? "");
}

/** Where MSG91 holds the photo they sent; null for anything else, and for one whose address is not MSG91's own. */
function photoUrlOf(event: Msg91Event): string | null {
  const address = photoAddress(event);
  return address?.protocol === "https:" && MSG91_FILE_HOSTS.test(address.hostname) ? address.href : null;
}

/** The line for a file they sent, then its caption; undefined for any other message. A caption of STOP stops. */
function fileLineOf(event: Msg91Event): string | undefined {
  const first = firstSent(event);
  const kind = kindOf(event);
  const line = FILE_LINES.get(kind);
  if (line === undefined) return undefined;
  const captions = [event, parsedJson(event.content), first?.[String(kind)]].map(
    (field) => Captioned.safeParse(field).data?.caption,
  );
  const said = [wordsOf(event), ...captions].filter((words) => words !== undefined);
  const stop = said.find((words) => isStopReply(words));
  const caption = said.find((words) => words !== "");
  return stop ?? (caption === undefined ? line : `${line}: ${caption}`);
}

/**
 * One of our forms inside WhatsApp, finished, which WhatsApp reports as a message of theirs; what it booked is done
 * already (./whatsapp-forms.ts), so there are no words in it to file. A STOP sent in reply to one is a STOP.
 */
function isFinishedForm(event: Msg91Event): boolean {
  if (isStopReply(wordsOf(event) ?? "")) return false;
  const fields = JSON.stringify([event.interactive, event.content, event.button, event.messages]);
  return (
    fields.includes("nfm_reply") ||
    [fields, event.text ?? ""].some((said) => said.includes("flow_token") && said.includes(FORM_MARK))
  );
}

/** "919810000001" or "+91 98100 00001" as E.164; null for anything that is not a number. */
function numberOf(customerNumber: string | undefined): string | null {
  const digits = customerNumber?.replace(/\D/g, "") ?? "";
  return /^\d{8,15}$/.test(digits) ? `+${digits}` : null;
}

/** Whether an event is a message someone sent us. */
const isMessage = (event: Msg91Event): boolean => String(event.direction ?? "") === "0";

/** Whether an event reports on a message we sent. */
const isReport = (event: Msg91Event): boolean => String(event.direction ?? "") === "1";

/** A report without the words of the message it is on, which may be a login code. */
const reportAlone = ({ direction, eventName, customerNumber, requestId, uuid, reason }: Msg91Event) => ({
  ...{ direction, eventName, customerNumber },
  ...{ requestId, uuid, reason },
});

/** One event of MSG91's, for the inbound port: a receipt, a refusal, a message, or nothing we use. */
function inboundOf(event: Msg91Event): Inbound[] {
  const status = event.eventName?.toLowerCase() ?? "";
  if (isReport(event)) {
    const providerMessageId = event.requestId ?? event.uuid;
    if (providerMessageId === undefined) return [];
    if (status === "failed") return [{ kind: "refusal", providerMessageId, code: refusalCodeOf(event.reason) }];
    if (status !== "delivered" && status !== "read") return [];
    return [{ kind: "receipt", providerMessageId, read: status === "read" }];
  }
  if (!isMessage(event) || isFinishedForm(event)) return [];
  const text = fileLineOf(event) ?? wordsOf(event);
  const mobileE164 = numberOf(event.customerNumber);
  if (text === undefined || mobileE164 === null) return [];
  const first = firstSent(event);
  const ad = Referral.safeParse(first?.referral).data;
  const referral =
    ad === undefined
      ? null
      : { ctwaClid: ad.ctwa_clid ?? null, sourceId: ad.source_id ?? null, sourceUrl: ad.source_url ?? null };
  const button = pressedIn(event)?.id ?? null;
  const name = typeof event.customerName === "string" ? event.customerName : null;
  const providerMessageId = event.uuid ?? first?.id ?? null;
  const photoUrl = photoUrlOf(event);
  return [{ kind: "message", mobileE164, text, button, name, providerMessageId, referral, photoUrl }];
}

/** A message of a kind nothing here reads, as a sticker, is logged by its fields' names alone. */
const isUnread = (event: Msg91Event): boolean =>
  isMessage(event) && !isFinishedForm(event) && inboundOf(event).length === 0;

const msg91HookRoute = createRoute({
  method: "post",
  path: "/api/hooks/msg91",
  summary:
    "MSG91's WhatsApp webhook: delivery reports for the messages we sent, and the messages on our number, where a " +
    'STOP stops our messages; the token as "Authorization: Bearer <token>"',
  responses: {
    204: { description: "Taken, or ignored. Either way MSG91 need not send it again" },
    401: errorResponse("unauthorized: the token is wrong"),
    404: errorResponse("not_found: MSG91 is not the messaging provider, or its webhook has no MSG91_WEBHOOK_TOKEN"),
  },
});

export function registerMsg91Hook(app: App): void {
  app.openapi(msg91HookRoute, async (c) => {
    const { log } = c.var;
    const expected = c.var.config.settings.messaging.msg91?.webhookToken ?? null;
    if (expected === null) return refuse(c, "not_found");
    if (!(await secretsMatch(bearerToken(c), expected))) {
      log.warn("msg91_hook_unauthorized");
      await webhookRefused({ db: c.env.DB, alertOnce: c.var.deps.alertOnce, now: c.var.deps.now() }, "msg91");
      return refuse(c, "unauthorized");
    }
    await webhookTaken(c.var.deps.resolveAlert, "msg91");
    const parsed = BodySchema.safeParse(await c.req.json<unknown>().catch(() => null));
    if (!parsed.success) {
      log.warn("msg91_hook_unreadable");
      return c.body(null, 204);
    }
    const kept = await handToStaging(c, [parsed.data].flat(), (event) => ({
      mobileE164: numberOf(event.customerNumber),
      report: isReport(event),
      handed: isMessage(event) ? event : reportAlone(event),
    }));
    for (const event of kept.filter(isUnread)) log.info("msg91_message_unread", { fields: Object.keys(event) });
    for (const event of kept) {
      if (isMessage(event) && kindOf(event) === "image" && photoUrlOf(event) === null) {
        log.warn("msg91_photo_without_address", {
          fields: Object.keys(event),
          host: photoAddress(event)?.hostname ?? null,
        });
      }
    }
    log.info("msg91_inbound", { ...(await takeInbound(inboundContext(c), kept.flatMap(inboundOf))) });
    return c.body(null, 204);
  });
}
