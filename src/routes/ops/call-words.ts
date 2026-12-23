// The words of a flow's call, behind Access (Growth): its script, what it finds out, its tries and its longest wait,
// given and approved a version at a time. They are approved with us alone (src/domain/flows/call-wordings.ts).

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  approveCallWords,
  callWordings,
  setCallWords,
  type CallAt,
  type CallWording,
} from "../../domain/flows/call-wordings.ts";
import { listFlows } from "../../domain/flows/flows.ts";
import { isLocked } from "../../domain/messages/flow-messages.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { LONGEST_NAME, LONGEST_SCRIPT, type CallWordRefusal } from "../../policy/call-words.ts";
import { CallWords } from "../../policy/flows.ts";

const WordsSchema = z.object(CallWords.shape).strict().openapi("CallWords", {
  description: "The script says the first name as {{1}}. Its Hindi is empty until it is written.",
});
const DidSchema = z.object({ by: z.string(), at: z.iso.datetime() }).strict();

const CallWordingSchema = z
  .object({
    version: z.number().int(),
    words: WordsSchema,
    set: DidSchema,
    approved: z.union([DidSchema, z.null()]).openapi({
      description: "Who approved both languages, and when; null until someone does.",
    }),
  })
  .strict()
  .openapi("CallWording");

const CallWordingsSchema = z
  .object({
    locked: z.boolean().openapi({ description: "Whether no one may change them, as the flow or the step is locked." }),
    approved: z.union([CallWordingSchema, z.null()]).openapi({
      description: "The words a flow may be published with; null where no one has approved any.",
    }),
    draft: z.union([CallWordingSchema, z.null()]).openapi({
      description: "The words after them, to approve; null where there are none.",
    }),
    revision: z.union([z.uuid(), z.null()]).openapi({
      description: "The newest words as they stand, which a change or an approval names; null where there are none.",
    }),
    longest: z.object({ script: z.number().int(), name: z.number().int() }).strict().openapi({
      description: "The longest a script, and the name of something to find out, may be, in characters.",
    }),
  })
  .strict()
  .openapi("CallWordings");

const answer = {
  description: "The call's words as they now stand",
  ...json(z.object({ call: CallWordingsSchema }).strict().openapi("CallWordsAnswer")),
};
const params = z.object({
  id: z.string().min(1).max(100),
  step: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
});
const PATH = "/api/flows/{id}/calls/{step}/words";
const NO_FLOW = errorResponse("not_found: there is no such flow");

const oneRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "The words of a flow's call: those approved, and those to approve",
  request: { params },
  responses: { 200: answer, 404: NO_FLOW },
});

const setRoute = opsRoute({
  method: "patch",
  path: PATH,
  summary: "Give a flow's call new words, which it is published with only once they are approved",
  description: "The step may be given its words before the flow's draft has it.",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({
            words: WordsSchema,
            revision: z.union([z.uuid(), z.null()]).openapi({ description: "The `revision` they were written over." }),
          })
          .strict()
          .openapi("CallWordsSet"),
      ),
    },
  },
  responses: {
    200: answer,
    400: errorResponse(
      "invalid_request: fields names what is wrong, and where. en or hi, with empty, holes (a detail that is not the " +
        "first name), hair_system, price, visits, placeholder, length, link or language, as en.price. The place of the " +
        "thing to find out, from 0, with one of those, line_break, asked_twice or too_many (of its answers), as " +
        "asks.1.asked_twice. Or asks.too_many",
    ),
    404: NO_FLOW,
    409: errorResponse("superseded: someone changed the words first; not_changeable: the flow or the step is locked"),
  },
});

const approveRoute = opsRoute({
  method: "post",
  path: `${PATH}/approve`,
  summary: "Approve a call's new words in both languages at once",
  request: {
    params,
    body: { required: true, ...json(z.object({ revision: z.uuid() }).strict().openapi("CallWordsApprove")) },
  },
  responses: {
    200: answer,
    400: errorResponse("invalid_request: fields names hi where no Hindi is written"),
    404: NO_FLOW,
    409: errorResponse(
      "superseded: the words changed, or were approved, since they were read; not_changeable: the flow or the step is locked",
    ),
  },
});

type Ops = Context<AppEnv>;
const writtenBy = (c: Ops) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

interface Held extends CallAt {
  readonly locked: boolean;
}
/** A call of a flow, and whether its words are locked; null where there is no such flow. */
async function heldCall(c: Ops, { id, step }: z.infer<typeof params>): Promise<Held | null> {
  const flows = await listFlows(c.env.DB, c.var.deps.now(), c.var.log);
  const flow = flows.find((each) => each.id === id);
  return flow === undefined ? null : { flow: id, step, locked: isLocked(flow, step) };
}

/** The field a refusal names: "en.price", "asks.1.asked_twice" or "asks.too_many". */
const fieldOf = (refused: CallWordRefusal): string =>
  refused.at === "asks" && refused.ask !== null
    ? `asks.${String(refused.ask)}.${refused.why}`
    : `${refused.at}.${refused.why}`;

const shown = ({ version, words, set, approved }: CallWording) => ({ version, words, set, approved });

async function asItStands(c: Ops, { locked, ...at }: Held) {
  const { approved, draft } = await callWordings(c.env.DB, at);
  return {
    call: {
      locked,
      approved: approved === null ? null : shown(approved),
      draft: draft === null ? null : shown(draft),
      revision: (draft ?? approved)?.revision ?? null,
      longest: { script: LONGEST_SCRIPT, name: LONGEST_NAME },
    },
  };
}

export function registerOpsCallWords(app: App): void {
  app.openapi(oneRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    return held === null ? refuse(c, "not_found") : c.json(await asItStands(c, held), 200);
  });

  app.openapi(setRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const kept = await setCallWords(c.env.DB, { ...held, ...c.req.valid("json") }, writtenBy(c));
    if (kept.outcome === "conflict") return refuse(c, "superseded");
    if (kept.outcome === "refused") return refuse(c, "invalid_request", [fieldOf(kept.why)]);
    return c.json(await asItStands(c, held), 200);
  });

  app.openapi(approveRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const { outcome } = await approveCallWords(c.env.DB, { ...held, ...c.req.valid("json") }, writtenBy(c));
    if (outcome === "language_missing") return refuse(c, "invalid_request", ["hi"]);
    if (outcome !== "approved") return refuse(c, "superseded");
    return c.json(await asItStands(c, held), 200);
  });
}
