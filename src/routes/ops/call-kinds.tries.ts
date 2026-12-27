// A kind of call's words tried on one of the team (docs/decisions/0467-a-change-is-tried-first.md), behind Access: rung
// for whoever manages the team that has the kind, and read by whoever may read the kind. A number is never told or taken.

import { z } from "@hono/zod-openapi";
import { callKind, newestOf } from "../../domain/calls/call-kinds.ts";
import { followTry, openTry } from "../../domain/calls/ending-tries.ts";
import { addCaller } from "../../domain/calls/keeping-callers.ts";
import { triedNow, tryShown, type TriedNow } from "../../domain/calls/kind-tries.ts";
import { tryKind, type TryPlaced } from "../../domain/calls/placing-tries.ts";
import { testers } from "../../domain/ops/staff-mobiles.ts";
import { written } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse, type ErrorCode } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { wouldPermit } from "../../http/staff-access.ts";
import { createCallBudget } from "../../lib/call-budget.ts";
import { FIND_TYPES, managingKindsOf, VOICES } from "../../policy/call-kinds.ts";
import { LINE_ANSWERS } from "../../policy/call-scores.ts";
import { COMPARED, STANDS, TRIED_WORDS, TRY_STATES } from "../../policy/call-tries.ts";
import { RINGS_FROM, ringsFrom } from "../../policy/calls.ts";
import { CallerKept, params } from "../schemas/call-kinds.ts";
import { NO_KIND, NOT_THEIRS, PATH } from "./call-kinds.ts";
import { refusalOf, theirs } from "./call-kinds.updates.ts";

const Text = z.union([z.string(), z.null()]);
const Whole = z.union([z.number().int(), z.null()]);
const LanguageSchema = z.enum(["en", "hi"]);
const CountedSchema = z.union([z.object({ id: z.string(), score: z.number().int() }).strict(), z.null()]);

const CallerSchema = z
  .object({
    ...{ id: z.string(), name: z.string(), part: z.string(), goes_well: z.string() },
    is: z.enum(COMPARED),
    why: Text.openapi({ description: "What the new call did better or worse, where its reader said." }),
    broken: z.array(z.string()).openapi({ description: "The rules it broke on the new words." }),
    now: CountedSchema.openapi({ description: "The call that counts on the words calls go by." }),
    next: CountedSchema.openapi({ description: "The same on the draft; null where it says nothing new." }),
  })
  .strict();

const TrySchema = z
  .object({
    ...{ id: z.string(), caller: z.string(), staff: z.string(), language: LanguageSchema },
    state: z.enum(TRY_STATES),
    placed_at: z.iso.datetime(),
    ...{ seconds: Whole, score: Whole },
    voice: z.union([z.enum(VOICES), z.null()]).openapi({ description: "The one it was rung with." }),
    words: z.enum(TRIED_WORDS).openapi({ description: "Those it was rung by, against the newest as they are now." }),
    lines: z.array(z.object({ question: z.string(), answer: z.enum(LINE_ANSWERS), why: Text }).strict()),
    broken: z.array(z.object({ rule: z.string(), why: Text }).strict()),
    found: z.array(
      z
        .object({
          name: z.string(),
          type: z.enum(FIND_TYPES),
          answer: z.union([z.string(), z.number(), z.boolean(), z.null()]),
        })
        .strict(),
    ),
    turns: z.array(z.object({ who: z.enum(["assistant", "person"]), said: z.string() }).strict()),
  })
  .strict();

const readRoute = opsRoute({
  method: "get",
  path: `${PATH}/tries`,
  summary: "How a kind's callers did on its newest words and on those calls go by",
  request: {
    params,
    query: z.object({
      try: z.uuid().optional().openapi({ description: "The test call to give whole, however it stands." }),
    }),
  },
  responses: {
    200: {
      description: "The callers, the hours a call may go out, and one test call whole",
      ...json(
        z
          .object({
            revision: z.uuid().openapi({ description: "Of the newest version they were read for, as the kind has it." }),
            retired: z.boolean().openapi({ description: "Whether the kind was retired by then." }),
            callers: z.array(CallerSchema),
            stands: z.enum(STANDS).openapi({ description: "How the draft stands, for whoever approves it." }),
            alone: z.union([z.enum(["nothing_new", "first", "scorecard"]), z.null()]).openapi({
              description: "Why no caller is compared; null where they can be.",
            }),
            averages: z
              .union([z.object({ now: z.number().int(), next: z.number().int() }).strict(), z.null()])
              .openapi({ description: "Over the callers with both scores." }),
            hours: z
              .object({ opens: z.number().int(), closes: z.number().int(), rings: z.enum(RINGS_FROM) })
              .strict()
              .openapi({ description: "In minutes past midnight in India, and when the next call may go out." }),
            phones: z.array(z.string()).openapi({
              description: "Whose phone may ring, by their Access e-mail; none for one who may not ring it.",
            }),
            latest: z.union([TrySchema, z.null()]).openapi({
              description: "The one asked for, else the last that was scored; null where there is none.",
            }),
          })
          .strict()
          .openapi("CallKindTries"),
      ),
    },
    404: NO_KIND,
  },
});

const ringRoute = opsRoute({
  method: "post",
  path: `${PATH}/tries`,
  summary: "Ring one of the team by a kind's newest words, which no client's call goes by for it",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({
            id: z.uuid().openapi({ description: "Its own, by which it is read where the answer is lost." }),
            revision: z.uuid().openapi({ description: "The newest version as it was read." }),
            caller: z.string().max(64),
            to: z.email().max(254).openapi({ description: "The member of staff's Access e-mail." }),
            language: LanguageSchema,
          })
          .strict()
          .openapi("CallKindTry"),
      ),
    },
  },
  responses: {
    201: {
      description: "What came of ringing",
      ...json(
        z
          .object({
            state: z.enum(["calling", "placing", "not_placed", "held"]).openapi({
              description:
                "placing: no answer came, so the phone may ring, and it is looked for; held: not rung, as the kind's " +
                "words are on their way to the call provider.",
            }),
          })
          .strict()
          .openapi("CallKindTryRung"),
      ),
    },
    400: errorResponse(
      "invalid_request: fields names to where they have no mobile, caller where there is no such one, or what the words " +
        "still wait for, as an approval does",
    ),
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse(
      "superseded: the kind changed, was retired or went to another team since it was read; window_closed: outside the " +
        "hours calls go out; in_progress: that phone is on another test call; number_in_use: the mobile is a client's by now; " +
        "not_ready: staging does not call the mobile",
    ),
    503: errorResponse("unavailable: calls are off"),
  },
});

const addRoute = opsRoute({
  method: "post",
  path: `${PATH}/callers`,
  summary: "Add a caller to try a kind with, written by hand",
  request: { params, body: { required: true, ...json(CallerKept) } },
  responses: {
    204: { description: "Kept: read the kind's tries again to see it" },
    400: errorResponse("invalid_request: fields names the part and why, as part.number, name.empty or name.line_break"),
    403: NOT_THEIRS,
    404: NO_KIND,
    409: errorResponse(
      "name_taken: the kind has another caller of that name; superseded: it was retired or went to another team",
    ),
  },
});

const REFUSED = {
  calls_off: { code: "unavailable" },
  closed: { code: "window_closed" },
  conflict: { code: "superseded" },
  no_caller: { code: "invalid_request", fields: ["caller"] },
  nobody: { code: "invalid_request", fields: ["to"] },
  client: { code: "number_in_use" },
  off_allowlist: { code: "not_ready" },
  phone_taken: { code: "in_progress" },
} as const satisfies Record<
  Extract<TryPlaced, { state: "refused" }>["why"],
  { readonly code: ErrorCode; readonly fields?: readonly string[] }
>;

const counted = (one: { readonly id: string; readonly score: number } | null) =>
  one === null ? null : { id: one.id, score: one.score };
const callersShown = ({ callers, tried }: TriedNow, rules: readonly string[]) =>
  tried.callers.flatMap(({ caller, is, why, now, next }) => {
    const card = callers.find(({ id }) => id === caller);
    const broken = (next?.scored.broken ?? []).map(({ rule }) => rules[rule] ?? "");
    return card === undefined ? [] : [{ ...card, is, why, broken, now: counted(now), next: counted(next) }];
  });

export function registerOpsCallTries(app: App): void {
  app.openapi(readRoute, async (c) => {
    const db = c.env.DB;
    const kind = await callKind(db, c.req.valid("param").kind);
    if (kind === null) return refuse(c, "not_found");
    const { try: named } = c.req.valid("query");
    const { deps, log } = c.var;
    const now = deps.now();
    // Asked every few seconds while its drawer is open, so what it came to is read as soon as it is over.
    const open = named === undefined ? null : await openTry(db, kind.id, named);
    if (open !== null) await followTry({ db, provider: deps.calling, budget: createCallBudget(1), now, log }, open);
    const isTheirs = await wouldPermit(c, managingKindsOf(kind.team));
    const [stand, latest, inputs, phones] = await Promise.all([
      triedNow(db, kind),
      tryShown(db, kind, named ?? null),
      opsInputs(c),
      isTheirs ? testers(db) : [],
    ]);
    const { stands, alone, averages } = stand.tried;
    const { opens, closes } = inputs.callTimes;
    const callers = callersShown(stand, kind.draft?.shape.never ?? []);
    const hours = { opens, closes, rings: ringsFrom({ opens, closes }, now) };
    const of = { revision: newestOf(kind).revision, retired: kind.retired !== null };
    return c.json({ ...of, callers, stands, alone, averages, hours, phones, latest }, 200);
  });

  app.openapi(ringRoute, async (c) => {
    const kind = await theirs(c, c.req.valid("param").kind);
    if (typeof kind === "string") return refuse(c, kind);
    const { to, ...asked } = c.req.valid("json");
    const { config, deps, log } = c.var;
    const db = c.env.DB;
    const { callTimes: times } = await opsInputs(c);
    const rung = await tryKind(
      {
        ...{ db, provider: deps.calling, keeper: deps.callAgents, settings: config.settings.calling, times, log },
        pause: (ms) => new Promise((done) => setTimeout(done, ms)),
        clock: deps.now,
      },
      { ...asked, to: to.toLowerCase(), kind: kind.id, team: kind.team },
      written(c),
    );
    if (rung.state === "refused") {
      const refused = REFUSED[rung.why];
      return refuse(c, refused.code, "fields" in refused ? refused.fields : undefined);
    }
    if (rung.state === "unready") {
      const why = refusalOf(rung.why);
      return refuse(c, "invalid_request", why !== null && "fields" in why ? why.fields : undefined);
    }
    return c.json({ state: rung.state }, 201);
  });
  app.openapi(addRoute, async (c) => {
    const kind = await theirs(c, c.req.valid("param").kind);
    if (typeof kind === "string") return refuse(c, kind);
    const added = await addCaller(c.env.DB, kind, c.req.valid("json"), written(c));
    if (added.outcome === "wrong") return refuse(c, "invalid_request", [`${added.why.at}.${added.why.why}`]);
    if (added.outcome === "nothing") return refuse(c, "superseded");
    return added.outcome === "taken" ? refuse(c, "name_taken") : c.body(null, 204);
  });
}
