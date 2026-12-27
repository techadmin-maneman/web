// What changes a kind of call (./call-kinds.ts): its parts given, its draft approved, discarded or gone back from, and
// the kind retired or brought back, each for whoever manages the team it has.

import { z } from "@hono/zod-openapi";
import { tryAgentAgain } from "../../domain/calls/agent-standing.ts";
import {
  approveCallKind,
  changeCallKind,
  discardCallKind,
  goBackCallKind,
  type KindMoved,
} from "../../domain/calls/call-kind-changes.ts";
import { restoreCallKind, retireCallKind, type KindRetired } from "../../domain/calls/call-kind-record.ts";
import { callKind } from "../../domain/calls/call-kinds.ts";
import { written } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { permits } from "../../http/staff-access.ts";
import { refusedField } from "../../policy/call-kind-words.ts";
import { CallKindShape, managingKindsOf, type Team } from "../../policy/call-kinds.ts";
import { answer, asItStands, NO_KIND, NOT_THEIRS, PATH, type Ops } from "./call-kinds.ts";
import { params } from "../schemas/call-kinds.ts";

const LATE =
  "superseded: the kind changed, went to another team or was approved since it was read; not_changeable: it is retired";

/** An answer or a line as it is given: one that is new has no key yet. */
const givenKey = { key: z.union([z.string(), z.null()]) };
const shapeOf = CallKindShape.shape;
const [plain, listed] = shapeOf.finds.element.options;
const GivenSchema = z
  .object({
    revision: z.uuid().openapi({ description: "The `revision` the change was made over." }),
    ...z
      .object({
        ...shapeOf,
        finds: z.array(z.discriminatedUnion("type", [plain.extend(givenKey), listed.extend(givenKey)])),
        scorecard: z.array(shapeOf.scorecard.element.extend(givenKey)),
      })
      .partial().shape,
  })
  .strict()
  .openapi("CallKindSet", { description: "The parts it changes, each whole. A new answer or line has a null key." });

const setRoute = opsRoute({
  method: "patch",
  path: PATH,
  summary: "Change parts of a kind, which calls go by only once they are approved",
  request: { params, body: { required: true, ...json(GivenSchema) } },
  responses: {
    200: answer,
    400: errorResponse(
      "invalid_request: fields names what is wrong, and where: opening_en, opening_hi, brief or never with why, as " +
        "brief.price; an answer or a line by its place from 0 and its box, as finds.1.choices.twice; finds.too_many; key, " +
        "for one the kind never had; or library, where a file is retired or not there",
    ),
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse(LATE),
  },
});

const RevisionSchema = z.object({ revision: z.uuid() }).strict();
const ApproveSchema = RevisionSchema.extend({
  tries: z.array(z.uuid()).max(200).optional().openapi({
    description:
      "Each test call that counted as the draft was read, `now` and `next` of every caller; none is none read.",
  }),
}).openapi("CallKindApprove");
const approveRoute = opsRoute({
  method: "post",
  path: `${PATH}/approve`,
  summary: "Approve a kind's draft, which calls go by from then",
  request: { params, body: { required: true, ...json(ApproveSchema) } },
  responses: {
    200: answer,
    400: errorResponse(
      "invalid_request: fields names each part still missing, as brief or opening_hi; or library, where a file it uses is " +
        "retired, or `too_long` has by how much they are",
    ),
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse(
      `${LATE}, or a test call of it ended; in_use: a flow branches on what it takes out, and \`held_by\` has which`,
    ),
  },
});

const discardRoute = opsRoute({
  method: "post",
  path: `${PATH}/discard`,
  summary: "Discard a kind's draft, which leaves the approved version",
  request: { params, body: { required: true, ...json(RevisionSchema.openapi("CallKindDiscard")) } },
  responses: { 200: answer, 403: NOT_THEIRS, 404: NO_KIND, 409: errorResponse(LATE) },
});

const goBackRoute = opsRoute({
  method: "post",
  path: `${PATH}/go-back`,
  summary: "Bring an approved version back as the draft, in place of any there",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({ revision: z.uuid(), version: z.number().int().min(1) })
          .strict()
          .openapi("CallKindGoBack"),
      ),
    },
  },
  responses: { 200: answer, 403: NOT_THEIRS, 404: NO_KIND, 409: errorResponse(LATE) },
});

const retireRoute = opsRoute({
  method: "post",
  path: `${PATH}/retire`,
  summary: "Retire a kind no flow uses; its calls and its versions stay",
  request: { params },
  responses: {
    200: answer,
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse(
      "in_use: a flow uses it, and `used_by` has which; not_changeable: it answers our line; superseded: it is retired " +
        "already or went to another team",
    ),
  },
});

const restoreRoute = opsRoute({
  method: "post",
  path: `${PATH}/restore`,
  summary: "Bring a retired kind back as it was",
  request: { params },
  responses: {
    200: answer,
    400: errorResponse("invalid_request: library, where its calls would go by a file since retired"),
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse("superseded: it is back already, or went to another team"),
  },
});

const againRoute = opsRoute({
  method: "post",
  path: `${PATH}/try-again`,
  summary: "Send a kind's agent to the call provider again, where it was refused",
  request: { params },
  responses: {
    200: answer,
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse("superseded: nothing of it is refused any more, it is retired, or it went to another team"),
  },
});

/** The kind a route changes, with its team, where the caller manages that team; else why not. */
export async function theirs(c: Ops, id: string): Promise<{ id: string; team: Team } | "not_found" | "not_permitted"> {
  const kind = await callKind(c.env.DB, id);
  if (kind === null) return "not_found";
  return (await permits(c, managingKindsOf(kind.team))) ? { id, team: kind.team } : "not_permitted";
}

type Moved = KindMoved | KindRetired | Awaited<ReturnType<typeof restoreCallKind>>;
type Refused =
  | { readonly code: "invalid_request"; readonly fields: string[] }
  | { readonly code: "not_changeable" | "superseded" | "in_use" };
/** Why a move of a kind was not made; null once it was. */
export function refusalOf(moved: Moved): Refused | null {
  switch (moved.outcome) {
    case "done":
      return null;
    case "wrong":
      return { code: "invalid_request", fields: [refusedField(moved.why)] };
    case "missing":
      return { code: "invalid_request", fields: [...moved.parts] };
    case "unknown_key":
      return { code: "invalid_request", fields: ["key"] };
    case "files":
      return { code: "invalid_request", fields: ["library"] };
    case "in_use":
      return { code: "in_use" };
    case "retired":
    case "answers_our_line":
      return { code: "not_changeable" };
    case "conflict":
    case "nothing":
      return { code: "superseded" };
  }
}

/**
 * Makes a change of a kind for whoever manages its team, and answers with the kind as it then stands; `wrong` answers
 * where what was given is refused.
 */
async function moving<Wrong>(
  c: Ops,
  id: string,
  move: (kind: { readonly id: string; readonly team: Team }) => Promise<Moved>,
  wrong: (fields: string[]) => Wrong,
) {
  const kind = await theirs(c, id);
  if (typeof kind === "string") return refuse(c, kind);
  const refused = refusalOf(await move(kind));
  if (refused?.code === "invalid_request") return wrong(refused.fields);
  if (refused !== null) return refuse(c, refused.code);
  const stands = await asItStands(c, id);
  return stands === null ? refuse(c, "not_found") : c.json(stands, 200);
}

/** For a move that gives nothing of the kind's own, so nothing in it can be wrong. */
const gaveNothing = (fields: string[]): never => {
  throw new Error(`a kind of call was refused for ${fields.join(", ")}, which was not given`);
};

export function registerOpsCallKindUpdates(app: App): void {
  app.openapi(setRoute, (c) => {
    const { revision, ...changes } = c.req.valid("json");
    return moving(
      c,
      c.req.valid("param").kind,
      (kind) => changeCallKind(c.env.DB, { ...kind, revision, given: changes }, written(c)),
      (fields) => refuse(c, "invalid_request", fields),
    );
  });
  app.openapi(approveRoute, (c) =>
    moving(
      c,
      c.req.valid("param").kind,
      (kind) => approveCallKind(c.env.DB, { ...kind, ...c.req.valid("json") }, written(c)),
      (fields) => refuse(c, "invalid_request", fields),
    ),
  );
  app.openapi(discardRoute, (c) =>
    moving(
      c,
      c.req.valid("param").kind,
      (kind) => discardCallKind(c.env.DB, { ...kind, ...c.req.valid("json") }, written(c)),
      gaveNothing,
    ),
  );
  app.openapi(goBackRoute, (c) =>
    moving(
      c,
      c.req.valid("param").kind,
      (kind) => goBackCallKind(c.env.DB, { ...kind, ...c.req.valid("json") }, written(c)),
      gaveNothing,
    ),
  );
  app.openapi(retireRoute, (c) =>
    moving(c, c.req.valid("param").kind, (kind) => retireCallKind(c.env.DB, kind, written(c)), gaveNothing),
  );
  app.openapi(againRoute, (c) =>
    moving(
      c,
      c.req.valid("param").kind,
      (kind) => {
        const { callAgents } = c.var.deps;
        return callAgents === null
          ? Promise.resolve({ outcome: "conflict" })
          : tryAgentAgain(c.env.DB, { ...kind, provider: callAgents.name }, written(c));
      },
      gaveNothing,
    ),
  );
  app.openapi(restoreRoute, (c) =>
    moving(
      c,
      c.req.valid("param").kind,
      (kind) => restoreCallKind(c.env.DB, kind, written(c)),
      (fields) => refuse(c, "invalid_request", fields),
    ),
  );
}
