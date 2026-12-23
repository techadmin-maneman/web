// The messages ops write themselves for a flow, behind Access (Growth): added with their first words, renamed or given
// another kind, and copied. Their words are read, changed and approved as every message's are (./message-words.ts).

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { listFlows } from "../../domain/flows/flows.ts";
import { flowMessages, hidesALock } from "../../domain/messages/flow-messages.ts";
import {
  addOwnMessage,
  changeOwnMessage,
  copyMessage,
  ownMessage,
  ownMessages,
  type OwnMessageRow,
} from "../../domain/messages/own-messages.ts";
import { ownLabels } from "../../domain/messages/own-words.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { MESSAGE_PURPOSES } from "../../policy/consents.ts";
import { isAboutVisit } from "../../policy/flow-words.ts";
import { consentOfOwn, isOwnMessage, OWN_MESSAGE_KINDS, type OwnMessageId } from "../../policy/own-messages.ts";
import { bookingPageOf, fieldOf } from "./message-words.read.ts";

const Name = z.string().trim().min(1).max(100);
const Kind = z
  .enum(OWN_MESSAGE_KINDS)
  .openapi({ description: "visit: about their visit. promotional: anything else." });

const OwnSchema = z
  .object({
    message: z.string().openapi({ description: "Its ID, as a flow's step names it in `template`." }),
    name: z.string(),
    kind: Kind,
    kind_locked: z.boolean().openapi({
      description: "Whether its kind may not change, as it is a copy of one of the app's own.",
    }),
    consent: z.enum(MESSAGE_PURPOSES).openapi({
      description: "What the client must have said yes to for it to go: its kind says which, and no one chooses it.",
    }),
    about_visit: z.boolean().openapi({ description: "Whether its words may say the day of a visit." }),
    copied_from: z.union([z.string(), z.null()]).openapi({
      description: "The app's own message it was copied from, and goes as; null for one ops wrote.",
    }),
    locked: z.boolean().openapi({ description: "Whether no one may change it, as a flow it is in is locked." }),
    revision: z.string().openapi({ description: "The message as it stands, which a change names." }),
  })
  .strict()
  .openapi("OwnMessage");

const answer = (description: string) => ({
  description,
  ...json(z.object({ message: OwnSchema }).strict().openapi("OwnMessageAnswer")),
});

const FirstWordsSchema = z
  .object({
    text: z.string().max(4000).openapi({
      description: "Its details by their number: {{1}} the first name, {{2}} the visit's day, {{3}} the booking link.",
    }),
    button: z.union([z.string().max(200), z.null()]).openapi({
      description: "The label of the button that opens the booking page; null for none.",
    }),
  })
  .strict()
  .openapi("OwnMessageWords");

const listRoute = opsRoute({
  method: "get",
  path: "/api/flow-messages",
  summary: "Every message ops wrote themselves for a flow, with its kind and the consent that brings",
  responses: {
    200: {
      description: "The messages, the first made first",
      ...json(
        z
          .object({ messages: z.array(OwnSchema) })
          .strict()
          .openapi("OwnMessages"),
      ),
    },
  },
});

const addRoute = opsRoute({
  method: "post",
  path: "/api/flow-messages",
  summary: "Add a message with its first words, which nobody gets until they are approved and a flow sends it",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            flow: z.string().min(1).max(100).openapi({
              description: "The flow it is for: only one about a visit has a visit's day to say.",
            }),
            name: Name,
            kind: Kind,
            words: z
              .object({
                en: FirstWordsSchema,
                hi: z.union([FirstWordsSchema, z.null()]).openapi({ description: "Null until it is written." }),
              })
              .strict(),
          })
          .strict()
          .openapi("OwnMessageAdd", {
            description:
              "A promotional one is given its stop button. Its consent follows its kind, and is never given.",
          }),
      ),
    },
  },
  responses: {
    201: answer("The message added"),
    400: errorResponse(
      "invalid_request: fields names the language and what is wrong in it, en.text.price or hi.labels.length, as a " +
        "change of a message's words does",
    ),
    404: errorResponse("not_found: there is no such flow"),
  },
});

const setRoute = opsRoute({
  method: "patch",
  path: "/api/flow-messages/{message}",
  summary: "Rename a message ops wrote, or give it another kind",
  description:
    "Another kind brings another consent, so the words it had are let go, those going out included, and stand as new " +
    "ones to approve.",
  request: {
    params: z.object({ message: z.string().min(1).max(100) }),
    body: {
      required: true,
      ...json(
        z
          .object({ name: Name, kind: Kind, revision: z.string().min(1).max(100) })
          .strict()
          .openapi("OwnMessageSet"),
      ),
    },
  },
  responses: {
    200: answer("The message as it now stands"),
    400: errorResponse("invalid_request: fields names kind for a copy of one of the app's own, which keeps its kind"),
    404: errorResponse("not_found: ops wrote no such message"),
    409: errorResponse("superseded: someone changed it, or its words, first; not_changeable: the message is locked"),
  },
});

const copyRoute = opsRoute({
  method: "post",
  path: "/api/flow-messages/copy",
  summary: "Copy a message under a name of its own, with versions of its own from the start",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({ from: z.string().min(1).max(100), name: Name })
          .strict()
          .openapi("OwnMessageCopy"),
      ),
    },
  },
  responses: {
    201: answer("The copy"),
    404: errorResponse("not_found: no such message, or one of the app's own that goes at once and is not copied"),
  },
});

type Ops = Context<AppEnv>;
const writtenBy = (c: Ops) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

const flowsNow = (c: Ops) => listFlows(c.env.DB, c.var.deps.now(), c.var.log);

/** Whether a message's words, its name and its kind are locked: by a flow that has it, or by one that cannot be read. */
function locksOf(flows: Awaited<ReturnType<typeof flowsNow>>): (message: OwnMessageId) => boolean {
  const sent = flowMessages(flows);
  const allLocked = flows.some(hidesALock);
  return (message) => sent.get(message)?.locked ?? allLocked;
}

const shown = ({ id, name, kind, aboutVisit, copiedFrom, revision }: OwnMessageRow, locked: boolean) => ({
  message: id,
  name,
  kind,
  kind_locked: copiedFrom !== null,
  consent: consentOfOwn(kind),
  about_visit: aboutVisit,
  copied_from: copiedFrom,
  locked,
  revision,
});

/** A message just written, as it now stands. */
async function written(c: Ops, id: OwnMessageId) {
  const [message, flows] = await Promise.all([ownMessage(c.env.DB, id), flowsNow(c)]);
  if (message === null) throw new Error("the message just written is not there");
  return { message: shown(message, locksOf(flows)(id)) };
}

export function registerOpsFlowMessages(app: App): void {
  app.openapi(listRoute, async (c) => {
    const [messages, flows] = await Promise.all([ownMessages(c.env.DB), flowsNow(c)]);
    const isLocked = locksOf(flows);
    return c.json({ messages: messages.map((message) => shown(message, isLocked(message.id))) }, 200);
  });

  app.openapi(addRoute, async (c) => {
    const { flow: id, name, kind, words } = c.req.valid("json");
    const flow = (await flowsNow(c)).find((each) => each.id === id);
    if (flow === undefined) return refuse(c, "not_found");
    const definition = (flow.draft ?? flow.in_force)?.definition ?? null;
    const given = (language: "en" | "hi", { text, button }: z.infer<typeof FirstWordsSchema>) => ({
      text,
      labels: ownLabels(kind, button, language),
    });
    const message = {
      name,
      kind,
      aboutVisit: definition !== null && isAboutVisit(definition),
      words: { en: given("en", words.en), hi: words.hi === null ? null : given("hi", words.hi) },
    };
    const added = await addOwnMessage(c.env.DB, message, bookingPageOf(c), writtenBy(c));
    if (added.outcome === "refused") return refuse(c, "invalid_request", [`${added.language}.${fieldOf(added.why)}`]);
    return c.json(await written(c, added.id), 201);
  });

  app.openapi(copyRoute, async (c) => {
    const copied = await copyMessage(c.env.DB, c.req.valid("json"), writtenBy(c));
    return copied.outcome === "no_source" ? refuse(c, "not_found") : c.json(await written(c, copied.id), 201);
  });

  app.openapi(setRoute, async (c) => {
    const { message: id } = c.req.valid("param");
    if (!isOwnMessage(id)) return refuse(c, "not_found");
    const [message, flows] = await Promise.all([ownMessage(c.env.DB, id), flowsNow(c)]);
    if (message === null) return refuse(c, "not_found");
    if (locksOf(flows)(id)) return refuse(c, "not_changeable");
    const { outcome } = await changeOwnMessage(c.env.DB, { id, ...c.req.valid("json") }, writtenBy(c));
    if (outcome === "conflict") return refuse(c, "superseded");
    if (outcome === "kind_locked") return refuse(c, "invalid_request", ["kind"]);
    return c.json(await written(c, id), 200);
  });
}
