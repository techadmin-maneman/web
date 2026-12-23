// New words for the messages the flows send, behind Access (Growth;
// docs/decisions/0442-new-wording-goes-to-whatsapp.md): given, approved, and where WhatsApp stands on them.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { isKnownTemplate, type TemplateName } from "../../config/message-templates.ts";
import { listFlows } from "../../domain/flows/flows.ts";
import { flowMessages, type FlowMessage } from "../../domain/messages/flow-messages.ts";
import { detailsOf } from "../../domain/messages/template-samples.ts";
import {
  approveWording,
  firstHindiOf,
  LONGEST_LABEL,
  LONGEST_MESSAGE,
  setWording,
} from "../../domain/messages/wording-edits.ts";
import { messageWords, standingOf, wordingStandings, type Forms } from "../../domain/messages/wordings.ts";
import { WORDING_STANDINGS } from "../../policy/wording-standings.ts";
import { AT_ONCE, submitApproved } from "../../domain/messages/wordings-at-whatsapp.ts";
import { createCallBudget } from "../../lib/call-budget.ts";
import { giveUpWording, goBack } from "../../domain/messages/wordings-let-go.ts";
import { afterResponse } from "../../http/after-response.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { buttonsOf, newOf, wordsOf } from "./message-words.read.ts";

const StandingSchema = z.union([z.enum(WORDING_STANDINGS), z.null()]).openapi({
  description:
    "Where its new words stand. draft: ours to approve. approved: by us, and not sent to WhatsApp yet. not_received: " +
    "they never reached WhatsApp. refused: by WhatsApp in a language, filed as promotional included. " +
    "unreadable: what is kept of them cannot be read, and they are given up before any others are begun. Null where it " +
    "has none but those going out.",
});

const ButtonsSchema = z.array(
  z
    .object({
      kind: z.enum(["link", "stop", "app", "review", "reply", "copy_code"]).openapi({
        description:
          "What it does: opens a link of the message's own, stops our messages, opens the app or our Google reviews, " +
          "sends its label as a reply, or copies the code.",
      }),
      label: z.string().openapi({ description: "Empty for a sign-in code's button, whose label is WhatsApp's." }),
      locked: z.boolean().openapi({ description: "Whether its label may not change." }),
    })
    .strict(),
);
const DidSchema = z.object({ by: z.string(), at: z.iso.datetime() }).strict();

const wordsFields = {
  text: z.string().openapi({
    description:
      'Its details by their number in the message, "{{5}}". Empty for a sign-in code, whose words are WhatsApp\'s.',
  }),
  buttons: ButtonsSchema,
};
const GoingSchema = z.object(wordsFields).strict().openapi("MessageWordsGoing");

const NewSchema = z
  .object({
    ...wordsFields,
    status: z.enum(["draft", "approved", "with_whatsapp", "passed", "refused", "not_received", "promotional"]).openapi({
      description:
        "approved: by us, and not sent to WhatsApp yet, nor ever once the other language was refused. not_received: it " +
        "never reached WhatsApp, and saved and approved again it is sent anew. promotional: WhatsApp files it as " +
        "that, so it is not sent.",
    }),
    reason: z.union([z.string(), z.null()]).openapi({
      description: 'Why WhatsApp refused it, to follow "WhatsApp refused the Hindi:"; null where it gave no reason.',
    }),
    set: z.union([DidSchema, z.null()]).openapi({
      description: "Who gave these words, and when; null where they are carried over from the ones then going out.",
    }),
  })
  .strict()
  .openapi("MessageWordsNew");

const inBoth = <Schema extends z.ZodType>(schema: Schema, approved: string) =>
  z.object({
    en: z.union([schema, z.null()]),
    hi: z.union([schema, z.null()]),
    approved: z.union([DidSchema, z.null()]).openapi({ description: approved }),
  });

const MessageWordsSchema = z
  .object({
    message: z.string().openapi({ description: "The message, as a flow's step names it in `template`." }),
    locked: z.boolean().openapi({ description: "Whether no one may change its words, as a flow it is in is locked." }),
    standing: StandingSchema,
    going: inBoth(GoingSchema, "Who approved them, and when; null where they are the ones the app came with.")
      .extend({
        revision: z.union([z.uuid(), z.null()]).openapi({
          description:
            "What going back from them names; null where they are the ones the app came with, with none before.",
        }),
      })
      .strict()
      .openapi({
        description:
          "The words in force, in both languages until WhatsApp passes the new ones in both. The Hindi goes to clients " +
          "only for the messages up to the demo; a later one goes in English.",
      }),
    new: z
      .union([
        inBoth(NewSchema, "Who approved them, and when; null until someone does.")
          .extend({
            went_out: z.union([z.iso.datetime(), z.null()]).openapi({
              description: "When clients first got them, where WhatsApp has since taken them back; else null.",
            }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "The new words; a language that is null has none written, and they cannot be approved until it has. Null where " +
          "there are none, or where `standing` is unreadable.",
      }),
    history: z
      .array(inBoth(GoingSchema, "Who approved them, and when; null for the ones the app came with.").strict())
      .openapi({
        description:
          "The words in force, then each that went out before them, down to the ones the app came with. Going back " +
          "brings the second.",
      }),
    hindi_buttons: z.union([ButtonsSchema, z.null()]).openapi({
      description: "The buttons a first Hindi text begins with; null where there is one.",
    }),
    details: z
      .array(z.object({ number: z.number().int(), name: z.string(), en: z.string(), hi: z.string() }).strict())
      .openapi({
        description:
          "Each detail its words say, by its number in them: what it is called, and what it might say in each language.",
      }),
    revision: z.union([z.uuid(), z.null()]).openapi({
      description: "The new words as they stand, which a change or an approval names; null where there are none.",
    }),
    longest: z.object({ text: z.number().int(), label: z.number().int() }).strict().openapi({
      description: "The longest a text and a button's label may be, in characters.",
    }),
    submits: z.boolean().openapi({
      description: "Whether approved words go to WhatsApp from here; where they do not, they stay approved.",
    }),
  })
  .strict()
  .openapi("MessageWords");

const answer = {
  description: "The message as it now stands",
  ...json(z.object({ message: MessageWordsSchema }).strict().openapi("MessageWordsAnswer")),
};
const params = z.object({ message: z.string().min(1).max(100) });
const PATH = "/api/message-words/{message}";

const listRoute = opsRoute({
  method: "get",
  path: "/api/message-words",
  summary: "Every message the flows send, with where its new words stand",
  responses: {
    200: {
      description: "The messages, in the flows' order",
      ...json(
        z
          .object({
            messages: z.array(
              z
                .object({ message: z.string(), locked: z.boolean(), standing: StandingSchema })
                .strict()
                .openapi("MessageWordsSummary"),
            ),
          })
          .strict()
          .openapi("MessageWordsList"),
      ),
    },
  },
});

const oneRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "One message's words in each language: those going out, and the new ones",
  request: { params },
  responses: { 200: answer, 404: errorResponse("not_found: no flow sends it") },
});

const setRoute = opsRoute({
  method: "patch",
  path: PATH,
  summary: "Give a message new words in one language, which nobody gets until WhatsApp passes both",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({
            language: z.enum(["en", "hi"]),
            text: z.string().max(4000).openapi({
              description: "Empty takes out a Hindi text where the words going out have none.",
            }),
            labels: z.array(z.string().max(200)).max(10).openapi({
              description: "Every button's label in order, the locked ones as they are.",
            }),
            revision: z.union([z.uuid(), z.null()]).openapi({ description: "The `revision` they were written over." }),
            going_revision: z.union([z.uuid(), z.null()]).openapi({
              description: "The `going.revision` read with it, as someone may go back from those words meanwhile.",
            }),
          })
          .strict()
          .openapi("MessageWordsSet"),
      ),
    },
  },
  responses: {
    200: answer,
    400: errorResponse(
      "invalid_request: fields names text.empty, text.holes (a detail taken out or added), text.hair_system, " +
        "text.price, text.visits, text.placeholder, text.length, text.first_line, text.starts_on_detail, " +
        "text.ends_on_detail, text.link (a web or an email address, a UPI ID or a phone number typed in), " +
        "text.language (Hindi in the English, or English in the Hindi), labels.locked, labels.empty, labels.length, " +
        "labels.holes, " +
        "labels.hair_system, labels.price, labels.visits, labels.placeholder, labels.link or labels.language",
    ),
    404: errorResponse("not_found: no flow sends it"),
    409: errorResponse(
      "superseded: someone changed the words first; template_awaiting: WhatsApp has the last ones; not_changeable: " +
        "the message is locked, or its new words cannot be read and are given up first",
    ),
  },
});

const approveRoute = opsRoute({
  method: "post",
  path: `${PATH}/approve`,
  summary: "Approve a message's new words in both languages at once, and send them to WhatsApp",
  request: {
    params,
    body: { required: true, ...json(z.object({ revision: z.uuid() }).strict().openapi("MessageWordsApprove")) },
  },
  responses: {
    200: answer,
    400: errorResponse("invalid_request: fields names hi where no Hindi is written"),
    404: errorResponse("not_found: no flow sends it"),
    409: errorResponse(
      "superseded: the words changed, or were approved, since they were read; not_changeable: the message is locked, " +
        "or its new words cannot be read and are given up first",
    ),
  },
});

const revisionBody = (schema: string, description: string) => ({
  required: true,
  ...json(
    z
      .object({ revision: z.uuid().openapi({ description }) })
      .strict()
      .openapi(schema),
  ),
});

const giveUpRoute = opsRoute({
  method: "post",
  path: `${PATH}/give-up`,
  summary: "Give up a message's new words, whatever WhatsApp has done with them: the ones going out go on",
  request: { params, body: revisionBody("MessageWordsGiveUp", "The new words' `revision`.") },
  responses: {
    200: answer,
    404: errorResponse("not_found: no flow sends it"),
    409: errorResponse(
      "superseded: the words changed, or WhatsApp passed them, since they were read; not_changeable: the message is locked",
    ),
  },
});

const goBackRoute = opsRoute({
  method: "post",
  path: `${PATH}/go-back`,
  summary: "Go back from a message's words to the ones that went out before them, at once and without WhatsApp",
  description:
    "The ones before stay until others are approved: newer words approved or with WhatsApp are given up too.",
  request: { params, body: revisionBody("MessageWordsGoBack", "The `revision` of the words going out.") },
  responses: {
    200: answer,
    404: errorResponse("not_found: no flow sends it"),
    409: errorResponse("superseded: others go out since they were read; not_changeable: the message is locked"),
  },
});

type Ops = Context<AppEnv>;

export interface Held extends FlowMessage {
  readonly message: TemplateName;
}

/** A message a flow sends, by the step that does, and whether its words are locked; null for any other. */
export async function inFlows(c: Ops, message: string): Promise<Held | null> {
  if (!isKnownTemplate(message)) return null;
  const held = flowMessages(await listFlows(c.env.DB, c.var.deps.now(), c.var.log)).get(message);
  return held === undefined ? null : { message, ...held };
}

async function asItStands(c: Ops, { message, locked }: Held) {
  const { going, goingApproved, goingRevision, next, history } = await messageWords(c.env.DB, message);
  const inEach = ({ en, hi }: Forms) => ({
    en: en === null ? null : wordsOf(en),
    hi: hi === null ? null : wordsOf(hi),
  });
  const firstHindi = going.hi === null && next?.texts.hi === undefined ? firstHindiOf(going.en) : null;
  return {
    message,
    locked,
    standing: next === null ? null : standingOf(next),
    going: { ...inEach(going), approved: goingApproved, revision: goingRevision },
    history: history.map(({ forms, approved }) => ({ ...inEach(forms), approved })),
    new:
      next === null || next.isUnread
        ? null
        : {
            en: newOf(next.texts.en, "en"),
            hi: newOf(next.texts.hi, "hi"),
            approved: next.approved,
            went_out: next.wentOutAt,
          },
    hindi_buttons: firstHindi === null ? null : buttonsOf(firstHindi),
    details: detailsOf(message, [going.en, going.hi]),
    revision: next?.revision ?? null,
    longest: { text: LONGEST_MESSAGE, label: LONGEST_LABEL },
    submits: c.var.config.settings.messaging.msg91?.submitsWords === true,
  };
}

export const writtenBy = (c: Ops) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

/** Sends the words just approved to WhatsApp once ops have their answer; what fails here the job takes up. */
async function sendApproved(c: Ops): Promise<void> {
  const { config, deps, log } = c.var;
  const { msg91 } = config.settings.messaging;
  if (msg91 === null) return;
  const { environment } = config;
  const budget = createCallBudget(AT_ONCE);
  const sent = submitApproved({ db: c.env.DB, msg91, environment, fetch: deps.fetch, now: deps.now, log, budget });
  await afterResponse(
    c,
    sent.catch((error: unknown) => {
      log.error("message_words_submit_failed", { error });
    }),
  );
}

export function registerOpsMessageWords(app: App): void {
  app.openapi(listRoute, async (c) => {
    const [flows, standings] = await Promise.all([
      listFlows(c.env.DB, c.var.deps.now(), c.var.log),
      wordingStandings(c.env.DB),
    ]);
    const messages = [...flowMessages(flows)].map(([message, { locked }]) => ({
      message,
      locked,
      standing: standings.get(message) ?? null,
    }));
    return c.json({ messages }, 200);
  });

  app.openapi(oneRoute, async (c) => {
    const held = await inFlows(c, c.req.valid("param").message);
    if (held === null) return refuse(c, "not_found");
    return c.json({ message: await asItStands(c, held) }, 200);
  });

  app.openapi(setRoute, async (c) => {
    const held = await inFlows(c, c.req.valid("param").message);
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const { going_revision: goingRevision, ...words } = c.req.valid("json");
    const given = { message: held.message, sentBy: held, goingRevision, ...words };
    const { outcome } = await setWording(c.env.DB, given, writtenBy(c));
    if (outcome === "conflict") return refuse(c, "superseded");
    if (outcome === "with_whatsapp") return refuse(c, "template_awaiting");
    if (outcome === "unreadable") return refuse(c, "not_changeable");
    if (outcome !== "set") {
      const isLabel = outcome.startsWith("button_");
      const field = isLabel ? outcome.replace("button_", "labels.") : `text.${outcome}`;
      return refuse(c, "invalid_request", [field]);
    }
    return c.json({ message: await asItStands(c, held) }, 200);
  });

  app.openapi(approveRoute, async (c) => {
    const held = await inFlows(c, c.req.valid("param").message);
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const { revision } = c.req.valid("json");
    const given = { message: held.message, sentBy: held, revision };
    const { outcome } = await approveWording(c.env.DB, given, writtenBy(c));
    if (outcome === "language_missing") return refuse(c, "invalid_request", ["hi"]);
    if (outcome === "unreadable") return refuse(c, "not_changeable");
    if (outcome !== "approved") return refuse(c, "superseded");
    const message = await asItStands(c, held);
    await sendApproved(c);
    return c.json({ message }, 200);
  });

  app.openapi(giveUpRoute, async (c) => {
    const held = await inFlows(c, c.req.valid("param").message);
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const given = { message: held.message, sentBy: held, revision: c.req.valid("json").revision };
    const { outcome } = await giveUpWording(c.env.DB, given, writtenBy(c));
    if (outcome === "conflict") return refuse(c, "superseded");
    return c.json({ message: await asItStands(c, held) }, 200);
  });

  app.openapi(goBackRoute, async (c) => {
    const held = await inFlows(c, c.req.valid("param").message);
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const given = { message: held.message, sentBy: held, revision: c.req.valid("json").revision };
    const { outcome } = await goBack(c.env.DB, given, writtenBy(c));
    if (outcome === "conflict") return refuse(c, "superseded");
    return c.json({ message: await asItStands(c, held) }, 200);
  });
}
