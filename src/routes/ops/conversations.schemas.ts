// One thread of the Care inbox as the routes answer it (./conversations.ts; docs/decisions/0129-the-care-inbox.md): the
// chat, and each message, button, photograph and automatic message in it.

import { z } from "@hono/zod-openapi";
import { CHAT_PRESSES } from "../../config/whatsapp-menu.ts";
import { PIECE_REPORTS } from "../../domain/care/chat-thread.ts";
import { CLOSE_REASONS } from "../../domain/care/replies.ts";
import { PRIORITY_REASONS } from "../../policy/message-alerts.ts";
import { toldToUsFields } from "../schemas/calls-to-us.ts";

export const ConversationSchema = z
  .object({
    id: z.uuid(),
    person: z.union([z.object({ id: z.uuid(), name: z.string() }).strict(), z.null()]).openapi({
      description: "The client whose number it is; null for a number we do not know.",
    }),
    mobile: z.string().openapi({
      description: "The number it is on; for a chat on Instagram, which has none, what it is kept under.",
    }),
    instagram: z.union([z.string(), z.null()]).openapi({
      description: "Their account's name, for a chat on Instagram; null for one on WhatsApp.",
    }),
    second_number: z.boolean().openapi({
      description:
        "Whether the number is one of the client's beside the one they sign in with, each with its own chat.",
    }),
    state: z.enum(["open", "waiting", "closed"]),
    care_person: z.union([z.string(), z.null()]).openapi({
      description:
        "Who answers the client, by e-mail: their Care person, or a lead's owner in Growth; null for a number we do not " +
        "know, or someone given neither.",
    }),
    lead: z.boolean().openapi({ description: "Whether it is a lead's, whose owner in Growth answers it." }),
    care_name: z.union([z.string(), z.null()]).openapi({
      description: "The first name clients know the Care person by, once a manager has set it; null until then.",
    }),
    not_a_client: z.union([z.boolean(), z.null()]).openapi({
      description:
        "Whether Care marked them not a client; null where they may not be: they have done more than write, or we have " +
        "no record of them.",
    }),
    technician: z.union([z.object({ id: z.string(), name: z.string() }).strict(), z.null()]).openapi({
      description: "One of our technicians, by their number on record; Operations answer them.",
    }),
    covered_by: z.union([z.string(), z.null()]).openapi({
      description: "Who covers the Care person today, while they are off; null while they are on.",
    }),
    last_message_at: z.iso.datetime(),
    priority: z.union([z.enum(PRIORITY_REASONS), z.null()]).openapi({
      description:
        "Why it comes first among those waiting on us: they asked for a person, reported a problem, or have a visit " +
        "today or tomorrow; null where it does not.",
    }),
    never_wrote: z.boolean().openapi({
      description: "Whether we have only ever written to them: no reply of ours reaches them until they write.",
    }),
    no_contact: z.boolean().openapi({
      description: "Whether they asked us not to contact them, and have not agreed to it since.",
    }),
    last_line: z.union([z.string(), z.null()]).openapi({
      description:
        "The last thing said or pressed in the chat; where nobody has, our latest automatic message. Null in a " +
        "thread read by itself, and for one kept before its words were.",
    }),
    last_message: z.union([z.string(), z.null()]).openapi({
      description: "Where last_line is null in the list, the kind of our latest automatic message.",
    }),
    waiting_since: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "When the client last wrote, unanswered since; null when nothing waits on us.",
    }),
    reply_by: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "When our reply is due, by the Care hours ops set (care_times); null when nothing waits on us.",
    }),
  })
  .strict()
  .openapi("Conversation");

const PhotoSchema = z
  .union([
    z
      .object({
        id: z.uuid(),
        state: z.enum(["coming", "kept", "lost"]),
        width: z.union([z.number().int(), z.null()]),
        height: z.union([z.number().int(), z.null()]),
      })
      .strict(),
    z.null(),
  ])
  .openapi({
    description:
      "The photograph that came or went with it: kept, and read at its own address, the text then its caption alone, " +
      '"" for none; still coming from WhatsApp; or lost. Null for words alone.',
  });

const ItemSchema = z
  .union([
    z
      .object({
        kind: z.enum(["in", "out", "note"]),
        at: z.iso.datetime(),
        author: z.string(),
        text: z.union([z.string(), z.null()]),
        delivery: z.union([z.enum(["sent", "failed", "unconfirmed"]), z.null()]).openapi({
          description: "For a reply; unconfirmed where the provider never answered, so it may have gone.",
        }),
        delivered_at: z.union([z.iso.datetime(), z.null()]).openapi({
          description: "When WhatsApp delivered a reply; null until then, and for the client's messages and notes.",
        }),
        read_at: z.union([z.iso.datetime(), z.null()]).openapi({
          description: "When the client read a reply; null until then, and for the client's messages and notes.",
        }),
        refusal: z.union([z.object({ code: z.union([z.string(), z.null()]) }).strict(), z.null()]).openapi({
          description:
            "Where WhatsApp refused a reply after it was sent: its code, as 131047, or null where it gave none. " +
            "Null for the rest.",
        }),
        photo: PhotoSchema,
      })
      .strict(),
    z
      .object({
        kind: z.literal("press"),
        at: z.iso.datetime(),
        button: z
          .enum(CHAT_PRESSES)
          .openapi({ description: "The button they pressed: one of the WhatsApp menu's, or Answer here." }),
        text: z.union([z.string(), z.null()]).openapi({
          description: "The button's words, as they read on the client's phone; null once erased.",
        }),
      })
      .strict(),
    z
      .object({
        kind: z.literal("auto"),
        at: z.iso.datetime(),
        message: z.string().openapi({
          description: "The automatic message's kind, as outbound_messages names it, or the thread's own name for one.",
        }),
        text: z.union([z.string(), z.null()]).openapi({
          description:
            "Its words as they went, never a login code; null for one not gone yet, one sent before its words were " +
            "kept, and once erased.",
        }),
        buttons: z.array(z.string()).openapi({ description: "The words on its buttons." }),
        state: z.string(),
        delivered_at: z.union([z.iso.datetime(), z.null()]),
        read_at: z.union([z.iso.datetime(), z.null()]),
      })
      .strict(),
    z
      .object({ kind: z.literal("call_to_us"), id: z.uuid(), at: z.iso.datetime(), ...toldToUsFields })
      .strict()
      .openapi({ description: "A call they made to us, in its place among what was written." }),
  ])
  .openapi("ThreadItem");

export const ThreadSchema = z
  .object({
    conversation: ConversationSchema,
    items: z.array(ItemSchema),
    close_reason: z.union([z.enum(CLOSE_REASONS), z.null()]).openapi({
      description:
        "The reason the close opens on: the latest report still open in the chat's (ADR 0259); null for none.",
    }),
    piece_report: z.union([z.enum(PIECE_REPORTS), z.null()]).openapi({
      description:
        "That report's category where it is about the hair system the client wears, which the close asks whether it " +
        "failed (ADR 0273); null for none.",
    }),
  })
  .strict()
  .openapi("ConversationThread");
