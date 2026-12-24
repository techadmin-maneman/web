// The kinds of call, behind Access: what each says, finds out and is told, given and approved a version at a time
// (docs/decisions/0453-kinds-of-call.md). Growth's are changed by whoever manages Growth and Care's by whoever manages
// clients and care, which each route that changes one asks here, of the team the kind has.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  approveCallKind,
  changeCallKind,
  discardCallKind,
  goBackCallKind,
  type KindMoved,
} from "../../domain/calls/call-kind-changes.ts";
import { addCallKind, restoreCallKind, retireCallKind, type KindRetired } from "../../domain/calls/call-kind-record.ts";
import { callKind, listCallKinds, newestOf, type KindVersion } from "../../domain/calls/call-kinds.ts";
import { flowsBranchingOn, flowsUsing } from "../../domain/calls/kind-uses.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { permits, wouldPermit } from "../../http/staff-access.ts";
import { refusedField } from "../../policy/call-kind-words.ts";
import {
  answersLost,
  ANSWERS_OUR_LINE,
  CallKindShape,
  changesBetween,
  managingKindsOf,
  missingFrom,
  NEEDED,
  TEAMS,
  type Team,
} from "../../policy/call-kinds.ts";

const DidSchema = z.object({ by: z.string(), at: z.iso.datetime() }).strict();
const DidOrNull = z.union([DidSchema, z.null()]);
const FlowsSchema = z.array(z.object({ id: z.string(), name: z.string() }).strict());
const TeamSchema = z.enum(TEAMS);

const ShapeSchema = z
  .object(CallKindShape.shape)
  .strict()
  .openapi("CallKindShape", {
    description:
      "What a version of a kind holds. A text is empty, and the voice null, until someone gives it. The opening lines say " +
      "the first name as {{1}}. A flow and a past call read an answer by its key, which stays as its name changes.",
  });
const VersionSchema = z
  .object({
    version: z.number().int(),
    shape: ShapeSchema,
    set: DidOrNull.openapi({ description: "Who last changed it; null for one that came ready." }),
    approved: DidOrNull,
  })
  .strict()
  .openapi("CallKindVersion");

const ChangeSchema = z
  .object({
    part: z.enum([
      ...(["opening_en", "opening_hi", "brief", "finds", "scorecard"] as const),
      ...(["never", "low_below", "told", "books", "model", "voice", "team"] as const),
    ]),
    name: z.string().optional().openapi({ description: "The answer or the line, for finds and scorecard." }),
    how: z.enum(["added", "changed", "removed"]).optional(),
  })
  .strict();

const KindSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    team: TeamSchema.openapi({ description: "Who reviews its calls, and changes and approves it." }),
    mine: z.boolean().openapi({ description: "Whether the caller may change and approve it." }),
    retired: DidOrNull,
    keeps: z.boolean().openapi({ description: "Whether it answers our line, so it is never retired." }),
    used_by: FlowsSchema.openapi({ description: "The flows that use it, drafts included: none may as it is retired." }),
    live: z.union([VersionSchema, z.null()]).openapi({ description: "What calls go by; null until one is approved." }),
    draft: z.union([VersionSchema, z.null()]).openapi({ description: "The changes after it, not approved yet." }),
    held_by: FlowsSchema.openapi({
      description:
        "The flows that branch on an answer or a choice the draft takes out: it is not approved until they do not.",
    }),
    revision: z.uuid().openapi({ description: "The newest version as it stands, which a change names." }),
    history: z
      .array(
        z
          .object({
            version: z.number().int(),
            approved: DidSchema,
            changes: z.union([z.array(ChangeSchema), z.null()]).openapi({
              description: "What it changed of the version approved before it; null for the first.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "Every version approved, newest first." }),
  })
  .strict()
  .openapi("CallKind");

const answer = {
  description: "The kind as it now stands",
  ...json(z.object({ kind: KindSchema }).strict().openapi("CallKindAnswer")),
};
const params = z.object({ kind: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/) });
const PATH = "/api/call-kinds/{kind}";
const NO_KIND = errorResponse("not_found: there is no such kind");
const NOT_THEIRS = errorResponse("not_permitted: another team has this kind");
const LATE =
  "superseded: the kind changed, went to another team or was approved since it was read; not_changeable: it is retired";

const listRoute = opsRoute({
  method: "get",
  path: "/api/call-kinds",
  summary: "The kinds of call: whether each is approved, and what it waits for",
  responses: {
    200: {
      description: "The kinds, in order",
      ...json(
        z
          .object({
            kinds: z.array(
              z
                .object({
                  id: z.string(),
                  name: z.string(),
                  team: TeamSchema,
                  retired: z.boolean(),
                  approved: z.boolean().openapi({ description: "Whether calls have a version to go by." }),
                  changed: z.boolean().openapi({ description: "Whether a draft waits to be approved." }),
                  missing: z
                    .array(z.enum(NEEDED))
                    .openapi({ description: "What its draft cannot be approved without." }),
                })
                .strict(),
            ),
            teams: z.array(TeamSchema).openapi({ description: "The teams whose kinds the caller may add and change." }),
          })
          .strict()
          .openapi("CallKindList"),
      ),
    },
  },
});

const oneRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "A kind of call: what calls go by, its draft, and the versions before",
  request: { params },
  responses: { 200: answer, 404: NO_KIND },
});

const addRoute = opsRoute({
  method: "post",
  path: "/api/call-kinds",
  summary: "Add a kind of call, as a draft",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            name: z.string(),
            team: TeamSchema,
            copy_from: z.union([z.string(), z.null()]).openapi({ description: "The kind it begins as a copy of." }),
          })
          .strict()
          .openapi("CallKindAdd"),
      ),
    },
  },
  responses: {
    201: { ...answer, description: "The kind as it was added" },
    400: errorResponse(
      "invalid_request: fields names what is wrong: name with why, as name.twice where a kind has it already, or " +
        "copy_from where there is no such kind",
    ),
    403: NOT_THEIRS,
  },
});

/** An answer or a line as it is given: one that is new has no key yet. */
const given = <Shape extends z.ZodRawShape>(shape: Shape) =>
  z.object({ ...shape, key: z.union([z.string(), z.null()]) }).strict();
const shapeOf = CallKindShape.shape;
const [plain, listed] = shapeOf.finds.element.options;
const GivenSchema = z
  .object({
    revision: z.uuid().openapi({ description: "The `revision` the change was made over." }),
    ...z
      .object({
        ...shapeOf,
        finds: z.array(z.discriminatedUnion("type", [given(plain.shape), given(listed.shape)])),
        scorecard: z.array(given(shapeOf.scorecard.element.shape)),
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
        "brief.price; an answer or a line by its place from 0 and its box, as finds.1.choices.twice; finds.too_many; or " +
        "key, for one the kind never had",
    ),
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse(LATE),
  },
});

const RevisionSchema = z.object({ revision: z.uuid() }).strict();
const approveRoute = opsRoute({
  method: "post",
  path: `${PATH}/approve`,
  summary: "Approve a kind's draft, which calls go by from then",
  request: { params, body: { required: true, ...json(RevisionSchema.openapi("CallKindApprove")) } },
  responses: {
    200: answer,
    400: errorResponse("invalid_request: fields names each part still missing, as brief or opening_hi"),
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse(`${LATE}; in_use: a flow branches on what it takes out, and \`held_by\` has which`),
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
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse("superseded: it is back already, or went to another team"),
  },
});

type Ops = Context<AppEnv>;
const writtenBy = (c: Ops) => ({ actor: actorOf(c), requestId: c.var.requestId, now: c.var.deps.now() });
const versionShown = ({ version, shape, set, approved }: KindVersion) => ({ version, shape, set, approved });

/** A kind as its page shows it; null where there is none. */
async function asItStands(c: Ops, id: string) {
  const db = c.env.DB;
  const kind = await callKind(db, id);
  if (kind === null) return null;
  const { live, draft } = kind;
  const lost = live === null || draft === null ? [] : answersLost(live.shape, draft.shape);
  const approved = kind.versions.filter((version) => version.approved !== null);
  return {
    kind: {
      id,
      name: kind.name,
      team: kind.team,
      mine: await wouldPermit(c, managingKindsOf(kind.team)),
      retired: kind.retired,
      keeps: id === ANSWERS_OUR_LINE,
      used_by: [...(await flowsUsing(db, id))],
      live: live === null ? null : versionShown(live),
      draft: draft === null ? null : versionShown(draft),
      held_by: lost.length === 0 ? [] : [...(await flowsBranchingOn(db, id, JSON.stringify(lost)))],
      revision: newestOf(kind).revision,
      history: approved.flatMap(({ version, approved: did, shape }, at) => {
        const before = approved[at + 1];
        const changes = before === undefined ? null : changesBetween(before.shape, shape);
        return did === null
          ? []
          : [
              {
                version,
                approved: did,
                changes:
                  changes?.map((change) =>
                    "name" in change ? { part: change.part, name: change.name, how: change.how } : change,
                  ) ?? null,
              },
            ];
      }),
    },
  };
}

/** The kind a route changes, with its team, where the caller manages that team; else why not. */
async function theirs(c: Ops, id: string): Promise<{ id: string; team: Team } | "not_found" | "not_permitted"> {
  const kind = await callKind(c.env.DB, id);
  if (kind === null) return "not_found";
  return (await permits(c, managingKindsOf(kind.team))) ? { id, team: kind.team } : "not_permitted";
}

interface Refused {
  readonly code: "invalid_request" | "not_changeable" | "superseded" | "in_use";
  readonly fields?: string[];
}
/** Why a move of a kind was not made; null once it was. */
function refusalOf(moved: KindMoved | KindRetired): Refused | null {
  switch (moved.outcome) {
    case "done":
      return null;
    case "wrong":
      return { code: "invalid_request", fields: [refusedField(moved.why)] };
    case "missing":
      return { code: "invalid_request", fields: [...moved.parts] };
    case "unknown_key":
      return { code: "invalid_request", fields: ["key"] };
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

export function registerOpsCallKinds(app: App): void {
  app.openapi(listRoute, async (c) => {
    const kinds = await listCallKinds(c.env.DB);
    const mayChange = await Promise.all(TEAMS.map((team) => wouldPermit(c, managingKindsOf(team))));
    return c.json(
      {
        kinds: kinds.map(({ id, name, team, retired, live, draft }) => ({
          id,
          name,
          team,
          retired: retired !== null,
          approved: live !== null,
          changed: draft !== null,
          missing: draft === null ? [] : missingFrom(draft.shape),
        })),
        teams: TEAMS.filter((_, at) => mayChange[at]),
      },
      200,
    );
  });

  app.openapi(oneRoute, async (c) => {
    const stands = await asItStands(c, c.req.valid("param").kind);
    return stands === null ? refuse(c, "not_found") : c.json(stands, 200);
  });

  app.openapi(addRoute, async (c) => {
    const { name, team, copy_from: copyFrom } = c.req.valid("json");
    if (!(await permits(c, managingKindsOf(team)))) return refuse(c, "not_permitted");
    const added = await addCallKind(c.env.DB, { name, team, copyFrom }, writtenBy(c));
    if (added.outcome === "refused") return refuse(c, "invalid_request", [`name.${added.why}`]);
    if (added.outcome === "no_copy") return refuse(c, "invalid_request", ["copy_from"]);
    const stands = await asItStands(c, added.id);
    if (stands === null) throw new Error("a kind just added is not there");
    return c.json(stands, 201);
  });

  /** Makes a change of a kind for whoever manages its team, and answers with the kind as it then stands. */
  const moving = async (
    c: Ops,
    id: string,
    move: (kind: { readonly id: string; readonly team: Team }) => Promise<KindMoved | KindRetired>,
  ) => {
    const kind = await theirs(c, id);
    if (typeof kind === "string") return refuse(c, kind);
    const refused = refusalOf(await move(kind));
    if (refused !== null) return refuse(c, refused.code, refused.fields);
    const stands = await asItStands(c, id);
    return stands === null ? refuse(c, "not_found") : c.json(stands, 200);
  };

  app.openapi(setRoute, (c) => {
    const { revision, ...changes } = c.req.valid("json");
    return moving(c, c.req.valid("param").kind, (kind) =>
      changeCallKind(c.env.DB, { ...kind, revision, given: changes }, writtenBy(c)),
    );
  });
  app.openapi(approveRoute, (c) =>
    moving(c, c.req.valid("param").kind, (kind) =>
      approveCallKind(c.env.DB, { ...kind, ...c.req.valid("json") }, writtenBy(c)),
    ),
  );
  app.openapi(discardRoute, (c) =>
    moving(c, c.req.valid("param").kind, (kind) =>
      discardCallKind(c.env.DB, { ...kind, ...c.req.valid("json") }, writtenBy(c)),
    ),
  );
  app.openapi(goBackRoute, (c) =>
    moving(c, c.req.valid("param").kind, (kind) =>
      goBackCallKind(c.env.DB, { ...kind, ...c.req.valid("json") }, writtenBy(c)),
    ),
  );
  app.openapi(retireRoute, (c) =>
    moving(c, c.req.valid("param").kind, (kind) => retireCallKind(c.env.DB, kind, writtenBy(c))),
  );
  app.openapi(restoreRoute, (c) =>
    moving(c, c.req.valid("param").kind, (kind) => restoreCallKind(c.env.DB, kind, writtenBy(c))),
  );
}
