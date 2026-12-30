// The kinds of call, behind Access: what each says, finds out and is told, given and approved a version at a time
// (docs/decisions/0453-kinds-of-call.md). Growth's are changed by whoever manages Growth and Care's by whoever manages
// clients and care, which each route that changes one asks, of the team the kind has (./call-kinds.updates.ts).

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { agentStandings, changedOutside, hasOurWords, type AgentStanding } from "../../domain/calls/agent-standing.ts";
import { addCallKind } from "../../domain/calls/call-kind-record.ts";
import { callKind, listCallKinds, newestOf, type CallKind, type KindVersion } from "../../domain/calls/call-kinds.ts";
import { FAULTS } from "../../domain/calls/keeping-agents.ts";
import { tooLongTogether } from "../../domain/calls/kind-library.ts";
import { lastTests } from "../../domain/calls/kind-tries.ts";
import { flowsBranchingOn, flowsUsing } from "../../domain/calls/kind-uses.ts";
import { libraryItems, type LibraryItem } from "../../domain/calls/library.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { permits, wouldPermit } from "../../http/staff-access.ts";
import {
  answersLost,
  ANSWERS_OUR_LINE,
  CallKindShape,
  changesBetween,
  managingKindsOf,
  missingFrom,
  NEEDED,
  TEAMS,
} from "../../policy/call-kinds.ts";
import { isForEveryKind, LIBRARY_ROLES, pagesLong } from "../../policy/library.ts";
import { ChangeSchema, params } from "../schemas/call-kinds.ts";

const DidSchema = z.object({ by: z.string(), at: z.iso.datetime() }).strict();
const DidOrNull = z.union([DidSchema, z.null()]);
const FlowsSchema = z.array(z.object({ id: z.string(), name: z.string() }).strict());
const TeamSchema = z.enum(TEAMS);

const ShapeSchema = z
  .object(CallKindShape.shape)
  .strict()
  .openapi("CallKindShape", {
    description:
      "What a version of a kind holds. A text is empty until someone gives it. The opening lines say " +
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

const TooLongSchema = z
  .object({ pages: z.number().int(), longest: z.object({ id: z.string(), name: z.string() }).strict() })
  .strict();

const STATES = ["up_to_date", "updating", "getting_ready", "not_updated"] as const;
const AgentSchema = z
  .object({
    state: z
      .enum(STATES)
      .openapi({ description: "`not_updated` waits for somebody; every other comes right by itself." }),
    waits: z.boolean().openapi({
      description:
        "Whether its calls wait, as no words are live yet or a wish not to be called would not be heard; else they go by the words before.",
    }),
    synced: z.union([z.iso.datetime(), z.null()]).openapi({ description: "When it was last brought up to date." }),
    fault: z
      .union([
        z
          .object({
            why: z.enum(FAULTS),
            too_long: z.union([TooLongSchema, z.null()]).openapi({
              description: "By about how many pages the files its calls go by are too long together, and the longest.",
            }),
            again: z.boolean().openapi({
              description: "Whether it was refused, sent again as it was by somebody, and refused once more.",
            }),
            since: z.iso.datetime(),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "Why its last try failed; one unreachable is tried again by itself." }),
    changed_outside: z
      .union([
        z
          .object({
            found: z.iso.datetime(),
            put_back: z.union([z.iso.datetime(), z.null()]),
            parts: z.array(
              z.object({ part: z.enum(["opening_en", "opening_hi", "brief", "other"]), now: z.string() }).strict(),
            ),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "What somebody last changed of it at the call provider, and what it said there; `other` says nothing. For a " +
          "week, or until the kind is changed.",
      }),
  })
  .strict()
  .openapi("CallKindAgent");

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
    files: z
      .array(
        z
          .object({
            id: z.string(),
            name: z.string(),
            role: z.enum(LIBRARY_ROLES),
            own: z.boolean().openapi({ description: "Whether it is our own item, which every kind uses." }),
            retired: z.boolean(),
          })
          .strict(),
      )
      .openapi({ description: "What is in the library, A to Z, those retired included: `library` names them by ID." }),
    too_long: z.union([TooLongSchema, z.null()]).openapi({
      description:
        "By about how many pages the files its draft uses are too long together, and the longest: it is not approved then.",
    }),
    agent: z.union([AgentSchema, z.null()]).openapi({
      description:
        "How its agent at the call provider stands; null while it has none: not approved, retired, or no provider is set up.",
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

export const answer = {
  description: "The kind as it now stands",
  ...json(z.object({ kind: KindSchema }).strict().openapi("CallKindAnswer")),
};
export const PATH = "/api/call-kinds/{kind}";
export const NO_KIND = errorResponse("not_found: there is no such kind");
export const NOT_THEIRS = errorResponse("not_permitted: another team has this kind");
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
                  agent: z
                    .union([
                      z
                        .object({
                          state: z.enum(STATES),
                          why: z.union([z.enum(FAULTS), z.null()]),
                          changed_outside: z.boolean(),
                        })
                        .strict(),
                      z.null(),
                    ])
                    .openapi({
                      description:
                        "How its agent stands, why its last try failed, and whether somebody changed our words of it " +
                        "at the call provider, for its page to show; null while it has none.",
                    }),
                  last_test: z
                    .union([z.object({ score: z.number().int(), at: z.iso.datetime() }).strict(), z.null()])
                    .openapi({ description: "Its last test call scored on its newest words; null where none was." }),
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

export type Ops = Context<AppEnv>;
/** A version as its page has it: without a pick of a file every kind has, which gives it nothing. */
const versionShown = ({ version, shape, set, approved }: KindVersion, items: readonly LibraryItem[]) => {
  const library = shape.library.filter((id) => !items.some((item) => item.id === id && isForEveryKind(item)));
  return { version, shape: { ...shape, library }, set, approved };
};

/** How each kind's agent stands; none while no provider is set up. */
const standingsFor = async (c: Ops): Promise<ReadonlyMap<string, AgentStanding>> => {
  const { callAgents } = c.var.deps;
  return callAgents === null ? new Map<string, AgentStanding>() : agentStandings(c.env.DB, callAgents);
};

async function agentShown(c: Ops, kind: CallKind) {
  const { callAgents, now } = c.var.deps;
  const standing = (await standingsFor(c)).get(kind.id);
  if (callAgents === null || standing === undefined) return null;
  const changed = await changedOutside(c.env.DB, { provider: callAgents.name, kinds: [kind], now: now() });
  return {
    ...{ state: standing.state, waits: standing.waits, synced: standing.synced, fault: standing.fault },
    changed_outside: changed.get(kind.id) ?? null,
  };
}

/** A kind as its page shows it; null where there is none. */
export async function asItStands(c: Ops, id: string) {
  const db = c.env.DB;
  const kind = await callKind(db, id);
  if (kind === null) return null;
  const { live, draft } = kind;
  const lost = live === null || draft === null ? [] : answersLost(live.shape, draft.shape);
  const [agent, items, over] = await Promise.all([
    agentShown(c, kind),
    libraryItems(db),
    draft === null ? null : tooLongTogether(db, draft.shape.library),
  ]);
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
      live: live === null ? null : versionShown(live, items),
      draft: draft === null ? null : versionShown(draft, items),
      held_by: lost.length === 0 ? [] : [...(await flowsBranchingOn(db, id, JSON.stringify(lost)))],
      files: items.map(({ role, own, retired, ...item }) => ({
        ...{ id: item.id, name: item.name, role, own, retired: retired !== null },
      })),
      too_long: over === null ? null : { pages: pagesLong(over.over), longest: over.longest },
      agent,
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

export function registerOpsCallKinds(app: App): void {
  app.openapi(listRoute, async (c) => {
    const kinds = await listCallKinds(c.env.DB);
    const { callAgents, now } = c.var.deps;
    const [agents, tests, changed] = await Promise.all([
      standingsFor(c),
      lastTests(c.env.DB, kinds),
      callAgents === null ? null : changedOutside(c.env.DB, { provider: callAgents.name, kinds, now: now() }),
    ]);
    const mayChange = await Promise.all(TEAMS.map((team) => wouldPermit(c, managingKindsOf(team))));
    return c.json(
      {
        kinds: kinds.map(({ id, name, team, retired, live, draft }) => {
          const agent = agents.get(id);
          return {
            id,
            name,
            team,
            retired: retired !== null,
            approved: live !== null,
            changed: draft !== null,
            missing: draft === null ? [] : missingFrom(draft.shape),
            agent:
              agent === undefined
                ? null
                : {
                    state: agent.state,
                    why: agent.fault?.why ?? null,
                    changed_outside: hasOurWords(changed?.get(id)),
                  },
            last_test: tests.get(id) ?? null,
          };
        }),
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
    const added = await addCallKind(c.env.DB, { name, team, copyFrom }, written(c));
    if (added.outcome === "refused") return refuse(c, "invalid_request", [`name.${added.why}`]);
    if (added.outcome === "no_copy") return refuse(c, "invalid_request", ["copy_from"]);
    const stands = await asItStands(c, added.id);
    if (stands === null) throw new Error("a kind just added is not there");
    return c.json(stands, 201);
  });
}
