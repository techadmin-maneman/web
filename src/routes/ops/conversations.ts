// The Care inbox, behind Access (Customer Care; docs/decisions/0129-the-care-inbox.md).

import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { CityAsked } from "../schemas/city.ts";
import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { CursorQuery, cursorOf, NextCursor, placeOf } from "../../http/paging.ts";
import type { Context } from "hono";
import { staffMemberOf } from "../../http/audit.ts";
import { queueCrmContact } from "../../http/contact-sync.ts";
import type { AppEnv } from "../../http/context.ts";
import { INBOX_VIEWS, listConversations, PAGE_THREADS, countConversations } from "../../domain/care/inbox.ts";
import { failWornPiece } from "../../domain/inventory/piece-failures.ts";
import { addNote, chatPerson, CLOSE_REASONS, closeConversation, NotSent, replyTo } from "../../domain/care/replies.ts";
import { photoLink } from "../../domain/care/chat-photos.ts";
import { markNotAClient } from "../../domain/care/mark-not-a-client.ts";
import { routeReach } from "../../http/staff-access.ts";
import { narrowedTo } from "../../policy/access.ts";
import { CAPTION_MAX_CHARS } from "../../policy/chat-photos.ts";
import { changeOf, inboxContext, threadNow } from "../../http/chat-thread.ts";
import { clearingTasks } from "../../http/task-board.ts";
import { ConversationSchema, ThreadSchema } from "./conversations.schemas.ts";

const listRoute = opsRoute({
  method: "get",
  path: "/api/conversations",
  summary: "The Care inbox's threads of a view: those waiting on us, then the latest first, a page at a time",
  request: {
    query: z.object({
      view: z.enum(INBOX_VIEWS).default("open"),
      city: CityAsked,
      search: z.string().trim().max(80).optional().openapi({
        description: "A client's name, or a number, or part of either.",
      }),
      person: z.uuid().optional().openapi({
        description: "One client's chats alone, for their page, one whose number is theirs no more included.",
      }),
      ours: z.enum(["include"]).optional().openapi({
        description:
          "Chats nobody has written in, kept for our own messages alone, listed too; left out, they are not.",
      }),
      cursor: CursorQuery,
    }),
  },
  responses: {
    200: {
      description: "The threads",
      ...json(
        z
          .object({
            conversations: z.array(ConversationSchema).openapi({
              description:
                "On the first page, every one waiting on us, priority ones first and the longest waiting first in " +
                `each; then at most ${String(PAGE_THREADS)}, the latest first.`,
            }),
            next_cursor: NextCursor,
            counts: z
              .object({ open: z.number().int(), mine: z.number().int(), waiting: z.number().int() })
              .strict()
              .openapi({
                description:
                  "How many the chips count, over the same search and city: waiting on us, the caller's own still " +
                  "open, and waiting on the client.",
              }),
          })
          .strict()
          .openapi("Conversations"),
      ),
    },
    400: errorResponse("invalid_request: a cursor this list did not give"),
  },
});

/** A thread's place in the list, as the inbox gives it: when it last moved, and its id. */
const THREAD_PLACE = /^[^_]+_[^_]+$/;

const threadRoute = opsRoute({
  method: "get",
  path: "/api/conversations/{id}",
  summary: "One thread: the chat and every automatic message of ours to the client, in order",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: {
      description: "The thread",
      ...json(ThreadSchema),
    },
    404: errorResponse("not_found"),
  },
});

const Id = z.object({ id: z.uuid() });
const TextBody = z.object({ text: z.string().trim().min(1).max(4096) }).strict();
const ReplyBody = z
  .object({
    text: z
      .string()
      .trim()
      .max(4096)
      .openapi({
        description: `The words; with a photograph, its caption of at most ${String(CAPTION_MAX_CHARS)} characters, "" for none.`,
      }),
    photo_id: z.uuid().optional().openapi({ description: "A photograph uploaded to this chat, to go with it." }),
  })
  .strict()
  .refine(({ text, photo_id: photo }) => (photo === undefined ? text !== "" : text.length <= CAPTION_MAX_CHARS), {
    path: ["text"],
  })
  .openapi("ChatReply");
const answered = { description: "The thread as it now stands", ...json(ThreadSchema) };

const replyRoute = opsRoute({
  method: "post",
  path: "/api/conversations/{id}/replies",
  summary:
    "Reply where they wrote, from our number or our Instagram account; the reply is kept in the thread, sent or failed with why",
  request: { params: Id, body: { required: true, ...json(ReplyBody) } },
  responses: {
    200: answered,
    400: errorResponse(
      "invalid_request: no words and no photograph, a caption too long, more than Instagram's 1,000 bytes there, or a photo_id not uploaded to this chat or sent already",
    ),
    404: errorResponse("not_found: no such thread, or its client's record is erased"),
    409: errorResponse(
      "window_closed: the client has not written there within the time a reply in our own words may go (WhatsApp's and Instagram's 24 hours); words from the app do not count",
    ),
    500: errorResponse("internal_error: nothing was sent, as what became of it could not be kept"),
    503: errorResponse("unavailable: the provider sends no free text yet, or a photograph to an Instagram chat"),
    504: errorResponse("unconfirmed: it may have gone, and what became of it could not be kept or read"),
  },
});

const noteRoute = opsRoute({
  method: "post",
  path: "/api/conversations/{id}/notes",
  summary: "A note on the thread for staff alone, never sent",
  request: { params: Id, body: { required: true, ...json(TextBody.openapi("ChatNote")) } },
  responses: { 200: answered, 404: errorResponse("not_found") },
});

const closeRoute = opsRoute({
  method: "post",
  path: "/api/conversations/{id}/close",
  summary: "Close the thread with what it was about; the client writing again reopens it",
  request: {
    params: Id,
    body: {
      required: true,
      ...json(
        z
          .object({
            reason: z.enum(CLOSE_REASONS),
            failure_reason: z
              .string()
              .min(1)
              .max(64)
              .optional()
              .openapi({
                description:
                  "Where the hair system the client wears was at fault: why it failed, by a code of the job sheet's " +
                  "failure_reasons; it is marked failed today (ADR 0273). Left out where it was not.",
              }),
          })
          .strict()
          .openapi("ChatClose"),
      ),
    },
  },
  responses: {
    200: answered,
    400: errorResponse(
      "invalid_request: failure_reason is not on the failure list, or the client on the chat's number wears no hair system",
    ),
    404: errorResponse("not_found"),
  },
});

const notAClientRoute = opsRoute({
  method: "post",
  path: "/api/conversations/{id}/not-a-client",
  summary:
    "Mark whoever wrote not a client, which takes them off the leads and closes the thread; or take the mark back",
  request: {
    params: Id,
    body: {
      required: true,
      ...json(z.object({ not_a_client: z.boolean() }).strict().openapi("NotAClient")),
    },
  },
  responses: {
    200: answered,
    400: errorResponse(
      "invalid_request: they have done more than write to us: booked, left their number or held a time",
    ),
    404: errorResponse("not_found: no such thread, or nobody on record wrote it"),
  },
});

/** The link WhatsApp reads a photograph by as it sends the reply. */
async function linkTo(c: Context<AppEnv>, photoId: string): Promise<string> {
  const { environment, settings } = c.var.config;
  return `${PUBLIC_ORIGIN[environment]}${await photoLink(settings.tryon.linkSigningKey, photoId, c.var.deps.now())}`;
}

function registerAnswers(app: App): void {
  app.openapi(replyRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { text, photo_id: photoId } = c.req.valid("json");
    const photo = photoId === undefined ? {} : { photo: { id: photoId, link: () => linkTo(c, photoId) } };
    const person = await chatPerson(c.env.DB, id);
    let isAsked = false;
    const beforeSending = async () => {
      await c.var.keepUnconfirmed?.().catch((cause: unknown) => {
        throw new NotSent("what became of a reply could not be kept", { cause });
      });
    };
    const onAsking = () => {
      isAsked = true;
    };
    const change = { ...changeOf(c, id), text, ...photo, beforeSending, onAsking };
    const answer = async () => {
      const replied = await clearingTasks(c, { person, how: "chat_replied" }, () =>
        replyTo(c.env.DB, c.var.deps, c.var.config.settings.messaging, change),
      );
      return { replied, thread: isAsked && replied !== "unkept" ? await threadNow(c, id) : null };
    };
    const answered = await answer().catch((error: unknown) => {
      c.var.log.error("reply_not_answered", { asked: isAsked, error });
      // Its key is let go, and its words say to try again.
      if (error instanceof NotSent) return "not_sent" as const;
      if (isAsked) return "unconfirmed" as const;
      throw error;
    });
    if (answered === "not_sent") return refuse(c, "internal_error");
    if (answered === "unconfirmed") return refuse(c, "unconfirmed");
    const { replied, thread } = answered;
    if (replied === "no_photo") return refuse(c, "invalid_request", ["photo_id"]);
    if (replied === "too_long") return refuse(c, "invalid_request", ["text"]);
    if (replied === "not_found" || replied === "erased") return refuse(c, "not_found");
    if (replied === "unavailable") return refuse(c, "unavailable");
    if (replied === "window_closed") return refuse(c, "window_closed");
    return thread === null ? refuse(c, "unconfirmed") : c.json(thread, 200);
  });

  app.openapi(noteRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await addNote(c.env.DB, { ...changeOf(c, id), text: c.req.valid("json").text })) === "not_found") {
      return refuse(c, "not_found");
    }
    const thread = await threadNow(c, id);
    return thread === null ? refuse(c, "not_found") : c.json(thread, 200);
  });

  app.openapi(closeRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { reason, failure_reason: failure } = c.req.valid("json");
    if (failure !== undefined) {
      const failed = await failWornPiece(c.env.DB, { conversationId: id, reason: failure }, changeOf(c, id));
      if (!failed.ok) return refuse(c, failed.code === "not_found" ? "not_found" : "invalid_request", failed.fields);
    }
    const person = await chatPerson(c.env.DB, id);
    const closed = await clearingTasks(c, { person, how: "closed", reason }, () =>
      closeConversation(c.env.DB, { ...changeOf(c, id), reason }),
    );
    if (closed === "not_found") return refuse(c, "not_found");
    const thread = await threadNow(c, id);
    if (thread === null) return refuse(c, "not_found");
    // The client's CRM lead gets when they were last in touch, and what about.
    if (thread.conversation.person !== null) await queueCrmContact(c, thread.conversation.person.id);
    return c.json(thread, 200);
  });
}

export function registerOpsConversations(app: App): void {
  registerAnswers(app);
  app.openapi(notAClientRoute, async (c) => {
    const { id } = c.req.valid("param");
    const marked = c.req.valid("json").not_a_client;
    const done = await markNotAClient(c.env.DB, { ...changeOf(c, id), marked });
    if (done === "did_more") return refuse(c, "invalid_request", ["not_a_client"]);
    if (done === "not_found") return refuse(c, "not_found");
    const thread = await threadNow(c, id);
    return thread === null ? refuse(c, "not_found") : c.json(thread, 200);
  });

  app.openapi(listRoute, async (c) => {
    const me = staffMemberOf(c)?.id ?? "";
    const { view, search, person, cursor, city, ours } = c.req.valid("query");
    const before = cursor === undefined ? undefined : placeOf(cursor);
    if (before === null || (before !== undefined && !THREAD_PLACE.test(before))) return refuse(c, "invalid_request");
    const context = await inboxContext(c);
    const reached = narrowedTo(await routeReach(c), city);
    const cities = reached.kind === "everywhere" ? undefined : [...reached.cities];
    const [page, counts] = await Promise.all([
      listConversations(c.env.DB, { view, me, search, person, before, cities, ours: ours === "include" }, context),
      countConversations(c.env.DB, { me, search, person, cities }, context),
    ]);
    const next = page.nextBefore === null ? null : cursorOf(page.nextBefore);
    return c.json({ conversations: page.conversations, next_cursor: next, counts }, 200);
  });

  app.openapi(threadRoute, async (c) => {
    const thread = await threadNow(c, c.req.valid("param").id);
    if (thread === null) return refuse(c, "not_found");
    return c.json(thread, 200);
  });
}
