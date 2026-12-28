// The AI calls each team reviews, behind Access (docs/decisions/0465-calls-reviewed.md): the list, one call whole, and
// what somebody says of it. A caller has the calls of their own team's kinds, in their own places (../../http/call-teams.ts).

import { z } from "@hono/zod-openapi";
import { keepCaller } from "../../domain/calls/keeping-callers.ts";
import { callsToReview, callToReview, noteOnCall, reviewCall, UNSCORED } from "../../domain/calls/reviewing-calls.ts";
import { written } from "../../http/audit.ts";
import { teamsRead, teamsReviewed } from "../../http/call-teams.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { FIND_TYPES, TEAMS, VOICES } from "../../policy/call-kinds.ts";
import { STANDINGS } from "../../policy/call-reviews.ts";
import { LINE_ANSWERS } from "../../policy/call-scores.ts";
import { CALL_RESULTS } from "../../policy/calls.ts";
import { cameToUsFields } from "../schemas/calls-to-us.ts";
import { CityAsked } from "../schemas/city.ts";

/** The longest a reason or a note may be, in characters. */
const LONGEST_SAID = 1000;

const Text = z.union([z.string(), z.null()]);
const LineAnswerSchema = z.enum(LINE_ANSWERS);
const ScoreSchema = z.union([z.number().int(), z.null()]);

const ListedSchema = z
  .object({
    id: z.string(),
    person: z.string().openapi({ description: "Their name; empty where we have none." }),
    mobile: z.union([z.string(), z.null()]).openapi({ description: "Their number, where we have no name; else null." }),
    kind: z.string(),
    standing: z.enum(STANDINGS),
    rules: z.array(z.string()).openapi({ description: "The rules it broke, as it stands." }),
    line: z
      .union([z.object({ question: z.string(), answer: z.enum(["no", "partly"]) }).strict(), z.null()])
      .openapi({ description: "The line that cost it most; null where none did." }),
    unscored: z.union([z.enum(UNSCORED), z.null()]).openapi({ description: "Why it has no score." }),
    score: ScoreSchema.openapi({ description: "To 100, as it stands." }),
    first_score: ScoreSchema.openapi({ description: "As it was first scored, which nothing changes." }),
    at: z.iso.datetime(),
    seconds: z.number(),
    reviewed: z.union([z.object({ by: z.string(), at: z.iso.datetime() }).strict(), z.null()]),
  })
  .strict()
  .openapi("CallToReview");

const listRoute = opsRoute({
  method: "get",
  path: "/api/calls",
  summary: "The AI calls the caller's teams review: those waiting, the worst first, or those reviewed, the last first",
  request: { query: z.object({ tab: z.enum(["waiting", "reviewed"]).default("waiting"), city: CityAsked }) },
  responses: {
    400: errorResponse("invalid_request: tab, for no such tab"),
    200: {
      description: "The calls, 200 at most",
      ...json(
        z
          .object({
            waiting: z.number().int().openapi({ description: "How many wait in all, whichever tab is asked." }),
            more: z.boolean().openapi({ description: "Whether the tab has more than those given." }),
            calls: z.array(ListedSchema),
          })
          .strict()
          .openapi("CallsToReview"),
      ),
    },
  },
});

const ByWhom = { by: z.string(), at: z.iso.datetime() };
const ChangeSchema = z
  .union([
    z
      .object({
        nth: z.number().int().openapi({ description: "Which review of the call it was, from 1." }),
        ...ByWhom,
        said: Text,
      })
      .strict(),
    z.null(),
  ])
  .openapi({ description: "Who last changed it; null where nobody did." });
const CallSchema = z
  .object({
    ...ListedSchema.shape,
    kind_id: z.string(),
    team: z.enum(TEAMS),
    result: z.enum(CALL_RESULTS),
    to_us: z.union([z.object(cameToUsFields).strict(), z.null()]).openapi({
      description: "Of a call they made to us, what it came to beside its result; null for one we placed.",
    }),
    low_below: z.number().openapi({ description: "Under what its kind's score was low as it was made." }),
    voice: z.union([z.enum(VOICES), z.null()]),
    reviews: z.number().int().openapi({ description: "How many times it was reviewed, which a review names." }),
    mine: z.boolean().openapi({ description: "Whether the caller may review it." }),
    turns: z.array(z.object({ who: z.enum(["assistant", "person"]), said: z.string() }).strict()),
    found: z.array(
      z
        .object({
          name: z.string(),
          type: z.enum(FIND_TYPES),
          answer: z.union([z.string(), z.number(), z.boolean(), z.null()]),
        })
        .strict(),
    ),
    lines: z.array(
      z
        .object({
          key: z.string(),
          question: z.string(),
          answer: LineAnswerSchema,
          first: LineAnswerSchema.openapi({ description: "Its answer as it was first scored." }),
          why: Text.openapi({ description: "Why it was first scored so, where the reader said." }),
          change: ChangeSchema,
        })
        .strict(),
    ),
    never: z.array(
      z.object({ rule: z.string(), broken: z.boolean(), first: z.boolean(), why: Text, change: ChangeSchema }).strict(),
    ),
    notes: z.array(z.object({ note: z.string(), by: z.string(), at: z.iso.datetime() }).strict()),
    last: z
      .union([z.object({ what: z.enum(["agreed", "line", "rules", "note"]), ...ByWhom }).strict(), z.null()])
      .openapi({ description: "The last review of it." }),
  })
  .strict()
  .openapi("ReviewedCall");

const params = z.object({ id: z.string().min(1).max(64) });
const PATH = "/api/calls/{id}";
/** A write answers with nothing: what a write answers is kept for a day, and what was said of a call is on it alone. */
const KEPT = { description: "Kept: the call as it now stands is read again" };
const NO_CALL = errorResponse("not_found: no such call of a kind of the caller's teams, within their cities");

const oneRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "One AI call: what was said, what it found out, its score, and what its team said of it",
  request: { params },
  responses: {
    200: {
      description: "The call as it now stands",
      ...json(z.object({ call: CallSchema }).strict().openapi("ReviewedCallAnswer")),
    },
    404: NO_CALL,
  },
});

const Said = z.string().trim().max(LONGEST_SAID);
const saidToo = { said: Said.optional().openapi({ description: "Why, where they say." }) };
const reviewRoute = opsRoute({
  method: "post",
  path: `${PATH}/review`,
  summary: "Agree with a call's score, or change a line or the rules it broke, which takes it off the list",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({
            over: z.number().int().min(0).openapi({ description: "The `reviews` of the call as it was read." }),
            verdict: z.discriminatedUnion("what", [
              z.object({ what: z.literal("agreed") }).strict(),
              z.object({ what: z.literal("line"), line: z.string(), answer: LineAnswerSchema, ...saidToo }).strict(),
              z
                .object({ what: z.literal("rules"), broken: z.array(z.number().int().min(0)).max(50), ...saidToo })
                .strict(),
            ]),
          })
          .strict()
          .openapi("CallReview"),
      ),
    },
  },
  responses: {
    204: KEPT,
    400: errorResponse(
      "invalid_request: verdict, for a line or a rule the call was not scored by, or that changes nothing",
    ),
    404: NO_CALL,
    409: errorResponse("superseded: somebody reviewed it since it was read, and it may be changed over theirs"),
  },
});

const noteRoute = opsRoute({
  method: "post",
  path: `${PATH}/note`,
  summary: "Add a note to a call, which leaves it where it is",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({ note: Said.min(1) })
          .strict()
          .openapi("CallNote"),
      ),
    },
  },
  responses: {
    204: KEPT,
    400: errorResponse("invalid_request: a note that is empty, or longer than a thousand characters"),
    404: NO_CALL,
  },
});

const keepRoute = opsRoute({
  method: "post",
  path: `${PATH}/keep-caller`,
  summary: "Keep a caller to try the call's kind with, naming nobody",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({
            name: z.string(),
            part: z.string().openapi({ description: "What to say, a line each." }),
            goes_well: z.string().openapi({ description: "When a call with this caller goes well." }),
          })
          .strict()
          .openapi("CallerKept"),
      ),
    },
  },
  responses: {
    204: KEPT,
    400: errorResponse(
      "invalid_request: fields names the part and why, as part.person, part.number or part.place where it tells of the " +
        "person; or name.empty, name.length or name.line_break",
    ),
    404: NO_CALL,
    409: errorResponse("name_taken: the kind has another caller of that name"),
  },
});

export function registerOpsCallReviews(app: App): void {
  app.openapi(listRoute, async (c) => {
    const { tab, city } = c.req.valid("query");
    const { waiting, more, calls } = await callsToReview(c.env.DB, await teamsRead(c, city), tab);
    return c.json({ waiting, more, calls: [...calls] }, 200);
  });

  app.openapi(oneRoute, async (c) => {
    const [seen, own] = await Promise.all([teamsRead(c), teamsReviewed(c)]);
    const call = await callToReview(c.env.DB, seen, c.req.valid("param").id, own);
    return call === null ? refuse(c, "not_found") : c.json({ call }, 200);
  });

  app.openapi(reviewRoute, async (c) => {
    const id = c.req.valid("param").id;
    const { over, verdict } = c.req.valid("json");
    const said = verdict.what === "agreed" || verdict.said === "" ? undefined : verdict.said;
    const review = { id, over, verdict: { ...verdict, said } };
    const reviewed = await reviewCall(c.env.DB, await teamsReviewed(c), review, written(c));
    if (reviewed === "nothing") return refuse(c, "not_found");
    if (reviewed === "unknown") return refuse(c, "invalid_request", ["verdict"]);
    return reviewed === "conflict" ? refuse(c, "superseded") : c.body(null, 204);
  });

  app.openapi(noteRoute, async (c) => {
    const id = c.req.valid("param").id;
    const noted = { id, note: c.req.valid("json").note };
    const kept = await noteOnCall(c.env.DB, await teamsReviewed(c), noted, written(c));
    return kept === "nothing" ? refuse(c, "not_found") : c.body(null, 204);
  });

  app.openapi(keepRoute, async (c) => {
    const id = c.req.valid("param").id;
    const kept = { id, caller: c.req.valid("json") };
    const done = await keepCaller(c.env.DB, await teamsReviewed(c), kept, written(c));
    if (done.outcome === "wrong") return refuse(c, "invalid_request", [`${done.why.at}.${done.why.why}`]);
    if (done.outcome === "nothing") return refuse(c, "not_found");
    return done.outcome === "taken" ? refuse(c, "name_taken") : c.body(null, 204);
  });
}
