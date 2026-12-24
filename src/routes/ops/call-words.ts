// The words of a flow's call, behind Access (Growth): its script, what it finds out, its tries and its longest wait,
// given and approved a version at a time. They are approved with us alone, and heard once the flow is published
// (src/domain/flows/call-words-in-flow.ts).

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { callStanding } from "../../domain/flows/call-standing.ts";
import type { CallAt } from "../../domain/flows/call-wordings.ts";
import {
  approveCallWords,
  changeCallWords,
  discardCallWords,
  goBackCallWords,
  type CallWordsMoved,
} from "../../domain/flows/call-words-in-flow.ts";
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

const ApprovedSchema = z.union([DidSchema, z.null()]);
const RevisionSchema = z.union([z.uuid(), z.null()]);

const CallStandingSchema = z
  .object({
    locked: z.boolean().openapi({ description: "Whether no one may change them, as the flow or the step is locked." }),
    going: z
      .union([z.object({ words: WordsSchema, approved: ApprovedSchema, revision: RevisionSchema }).strict(), z.null()])
      .openapi({ description: "What clients hear now; null until a version with the call is in force." }),
    new: z
      .union([
        z
          .object({
            words: WordsSchema,
            set: z.union([DidSchema, z.null()]),
            approved: ApprovedSchema,
            revision: RevisionSchema.openapi({ description: "What a test of them names once they are approved." }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "The words after those; null where there are none." }),
    standing: z.union([z.enum(["draft", "approved"]), z.null()]).openapi({
      description: "Where the new words stand. draft: ours to approve. approved: heard once the flow is published.",
    }),
    leaves: z.union([z.enum(["waiting", "heard"]), z.null()]).openapi({
      description:
        "What giving up the new words leaves. waiting: approved ones, still to be published. heard: those clients hear " +
        "now. Null where they cannot be given up.",
    }),
    history: z.array(z.object({ words: WordsSchema, approved: ApprovedSchema }).strict()).openapi({
      description:
        "The words in force, then those approved before them, then any heard since. Going back brings the second.",
    }),
    used_asks: z.array(WordsSchema.shape.asks.element).openapi({
      description:
        "Every answer the call has had, by its key, as it last was. A branch may read one, so a new answer takes the " +
        "key of none but the one it is again: the same name and type.",
    }),
    revision: RevisionSchema.openapi({
      description: "The newest words as they stand, which a change names; null where there are none.",
    }),
    longest: z.object({ script: z.number().int(), name: z.number().int() }).strict().openapi({
      description: "The longest a script, and the name of something to find out, may be, in characters.",
    }),
    calls_on: z.boolean().openapi({ description: "Whether calls are placed at all, a test among them." }),
  })
  .strict()
  .openapi("CallStanding");

const answer = {
  description: "The call's words as they now stand",
  ...json(z.object({ call: CallStandingSchema }).strict().openapi("CallWordsAnswer")),
};
export const callParams = z.object({
  id: z.string().min(1).max(100),
  step: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/),
});
const PATH = "/api/flows/{id}/calls/{step}/words";
const NO_FLOW = errorResponse("not_found: there is no such flow");

const oneRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "The words of a flow's call: those clients hear, the new ones, and those before",
  request: { params: callParams },
  responses: { 200: answer, 404: NO_FLOW },
});

const setRoute = opsRoute({
  method: "patch",
  path: PATH,
  summary: "Give a flow's call new words, which it is published with only once they are approved",
  description:
    "The step may be given its words before the flow's draft has it. Words back at ones approved before need no " +
    "second approval.",
  request: {
    params: callParams,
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
        "thing to find out, from 0, and its name or choices, with one of those or line_break, or asked_twice for a name, " +
        "choice_twice or too_many_choices for choices, as asks.1.name.asked_twice. Or asks.too_many; or flow, which asks after an answer they no longer find out; or held: a " +
        "lock or a limit of the flow keeps them out; or draft: something else in the flow already kept any draft of it out",
    ),
    404: NO_FLOW,
    409: errorResponse("superseded: someone changed the words first; not_changeable: the flow or the step is locked"),
  },
});

const FLOW_ASKS =
  "flow where it asks after an answer they do not find out, held where a lock or a limit of the flow keeps them out, " +
  "draft where something else in the flow already kept any draft of it out";
const LATE =
  "superseded: the words, or what clients hear, changed since they were read; not_changeable: they are locked";

const approveRoute = opsRoute({
  method: "post",
  path: `${PATH}/approve`,
  summary: "Approve a call's new words in both languages at once; the flow's draft then says them",
  request: {
    params: callParams,
    body: { required: true, ...json(z.object({ revision: z.uuid() }).strict().openapi("CallWordsApprove")) },
  },
  responses: {
    200: answer,
    400: errorResponse(`invalid_request: fields names hi where no Hindi is written, or ${FLOW_ASKS}`),
    404: NO_FLOW,
    409: errorResponse(LATE),
  },
});

const giveUpRoute = opsRoute({
  method: "post",
  path: `${PATH}/give-up`,
  summary: "Give up a call's new words: ones not approved alone, else the approved ones the flow's draft holds",
  request: {
    params: callParams,
    body: { required: true, ...json(z.object({ revision: z.uuid() }).strict().openapi("CallWordsGiveUp")) },
  },
  responses: {
    200: answer,
    400: errorResponse(`invalid_request: fields names ${FLOW_ASKS}`),
    404: NO_FLOW,
    409: errorResponse(LATE),
  },
});

const goBackRoute = opsRoute({
  method: "post",
  path: `${PATH}/go-back`,
  summary: "Have the flow's draft say the words approved before those in force, with no second approval",
  request: {
    params: callParams,
    body: {
      required: true,
      ...json(
        z
          .object({
            revision: z.uuid(),
            going_revision: z.uuid().openapi({ description: "The `going.revision` read with it." }),
          })
          .strict()
          .openapi("CallWordsGoBack"),
      ),
    },
  },
  responses: {
    200: answer,
    400: errorResponse(`invalid_request: fields names ${FLOW_ASKS}`),
    404: NO_FLOW,
    409: errorResponse(LATE),
  },
});

type Ops = Context<AppEnv>;
export const writtenBy = (c: Ops) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });

interface Held extends CallAt {
  readonly locked: boolean;
}
/** A call of a flow, and whether its words are locked; null where there is no such flow. */
export async function heldCall(c: Ops, { id, step }: z.infer<typeof callParams>): Promise<Held | null> {
  const flows = await listFlows(c.env.DB, c.var.deps.now(), c.var.log);
  const flow = flows.find((each) => each.id === id);
  return flow === undefined ? null : { flow: id, step, locked: isLocked(flow, step) };
}

/** The field a refusal names: "en.price", "asks.1.choices.price" or "asks.too_many". */
const fieldOf = (refused: CallWordRefusal): string =>
  refused.at === "asks" && refused.ask !== null
    ? `asks.${String(refused.ask)}.${refused.box}.${refused.why}`
    : `${refused.at}.${refused.why}`;

async function asItStands(c: Ops, { locked, ...at }: Held) {
  const { going, next, leaves, past, usedAsks, revision } = await callStanding(c.env.DB, at);
  const standing: "draft" | "approved" = next?.isDraft === true ? "draft" : "approved";
  return {
    call: {
      locked,
      going: going === null ? null : { words: going.words, approved: going.approved, revision: going.revision },
      new:
        next === null ? null : { words: next.words, set: next.set, approved: next.approved, revision: next.revision },
      standing: next === null ? null : standing,
      leaves,
      history: past.map(({ words, approved }) => ({ words, approved })),
      used_asks: [...usedAsks],
      revision,
      longest: { script: LONGEST_SCRIPT, name: LONGEST_NAME },
      calls_on: c.var.deps.calling !== null,
    },
  };
}

interface Refused {
  readonly code: "invalid_request" | "not_changeable" | "superseded";
  readonly fields?: string[];
}
/** Why a move of the words was not made; null once it was. */
function refusalOf(moved: CallWordsMoved): Refused | null {
  const { outcome } = moved;
  if (outcome === "done") return null;
  if (outcome === "language_missing") return { code: "invalid_request", fields: ["hi"] };
  if (outcome === "refused") return { code: "invalid_request", fields: [moved.why === "asks" ? "flow" : moved.why] };
  return { code: outcome === "locked" ? "not_changeable" : "superseded" };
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
    const kept = await changeCallWords(c.env.DB, { ...held, ...c.req.valid("json") }, writtenBy(c));
    if (kept.outcome === "wrong") return refuse(c, "invalid_request", [fieldOf(kept.why)]);
    const refused = refusalOf(kept);
    // Its flow may have been deleted since it was read, and its words with it.
    if (refused?.code === "superseded" && (await heldCall(c, c.req.valid("param"))) === null)
      return refuse(c, "not_found");
    if (refused !== null) return refuse(c, refused.code, refused.fields);
    return c.json(await asItStands(c, held), 200);
  });

  app.openapi(approveRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const refused = refusalOf(await approveCallWords(c.env.DB, { ...held, ...c.req.valid("json") }, writtenBy(c)));
    if (refused !== null) return refuse(c, refused.code, refused.fields);
    return c.json(await asItStands(c, held), 200);
  });

  app.openapi(giveUpRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const refused = refusalOf(await discardCallWords(c.env.DB, { ...held, ...c.req.valid("json") }, writtenBy(c)));
    if (refused !== null) return refuse(c, refused.code, refused.fields);
    return c.json(await asItStands(c, held), 200);
  });

  app.openapi(goBackRoute, async (c) => {
    const held = await heldCall(c, c.req.valid("param"));
    if (held === null) return refuse(c, "not_found");
    if (held.locked) return refuse(c, "not_changeable");
    const { revision, going_revision: going } = c.req.valid("json");
    const refused = refusalOf(await goBackCallWords(c.env.DB, { ...held, revision, going }, writtenBy(c)));
    if (refused !== null) return refuse(c, refused.code, refused.fields);
    return c.json(await asItStands(c, held), 200);
  });
}
