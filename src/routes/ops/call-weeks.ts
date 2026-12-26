// What each kind of AI call achieves, a week at a time, behind Access (docs/decisions/0465-calls-reviewed.md): the kinds
// of the caller's own teams, counted over the calls of their own places.

import { z } from "@hono/zod-openapi";
import { callWeek, kindWeeks, thisWeek, weekOf } from "../../domain/calls/call-weeks.ts";
import { teamsRead } from "../../http/call-teams.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { addDays } from "../../lib/india-time.ts";
import type { Ops } from "./call-kinds.ts";
import { ChangeSchema, params } from "./call-kinds.ts";
import { CityAsked } from "../schemas/city.ts";

const Count = z.number().int();
const CountOrNull = z.union([Count, z.null()]);

const FiguresSchema = z
  .object({
    placed: Count.openapi({ description: "Each call once, whatever its tries; one not called is not placed." }),
    answered: Count,
    worked: CountOrNull.openapi({ description: "Those that came to `worked_when`; null where the kind has none." }),
    score: CountOrNull.openapi({ description: "The average to 100, as the scores stand." }),
    scored: Count,
    broken: Count.openapi({ description: "Those that broke a rule." }),
    low_waiting: Count.openapi({ description: "Low, or with a rule broken, and still to review." }),
    cost_cents: z.union([z.number(), z.null()]).openapi({ description: "In US cents, as the provider reports it." }),
  })
  .strict()
  .openapi("CallFigures");
const FiguresOrNull = z.union([FiguresSchema, z.null()]);
const kindShown = {
  id: z.string(),
  name: z.string(),
  worked_when: z
    .union([z.string(), z.null()])
    .openapi({ description: "The answer that says a call worked, in words." }),
  low_below: z.number(),
  was: FiguresOrNull.openapi({ description: "The week before; null for none." }),
  is_first: z.boolean().openapi({ description: "Whether it had no call before this week." }),
};
const weekShown = {
  week: z.iso.date().openapi({ description: "Its Monday." }),
  this_week: z.iso.date().openapi({ description: "The Monday of the week that is not over yet, in India." }),
};

const SentenceSchema = z
  .object({
    kind: z.string(),
    name: z.string(),
    score: Count,
    was: CountOrNull,
    is_first: z.boolean(),
    line: z
      .union([z.object({ question: z.string(), lost: Count, known: Count }).strict(), z.null()])
      .openapi({ description: "The line that cost it most, and on how many of the calls it could be told on." }),
    low_waiting: Count,
  })
  .strict();

const query = z.object({
  week: z.iso.date().optional().openapi({ description: "Any day of the week; the week before this one if none." }),
  city: CityAsked,
});
const weekRoute = opsRoute({
  method: "get",
  path: "/api/call-weeks",
  summary: "What each kind of AI call came to in a week, Monday to Sunday in India, beside the week before",
  request: { query },
  responses: {
    400: errorResponse("invalid_request: week, for no day"),
    200: {
      description: "The kinds that had a call, and the one the week's sentence is about",
      ...json(
        z
          .object({
            ...weekShown,
            kinds: z.array(
              z
                .object({ ...kindShown, ...FiguresSchema.shape })
                .strict()
                .openapi("CallKindInWeek"),
            ),
            sentence: z.union([SentenceSchema, z.null()]).openapi({
              description: "Of a kind under its low mark, else the one that fell most; null for neither, or this week.",
            }),
          })
          .strict()
          .openapi("CallWeek"),
      ),
    },
  },
});

const YesOf = z.object({ yes: Count, known: Count }).strict();
const kindRoute = opsRoute({
  method: "get",
  path: "/api/call-weeks/{kind}",
  summary: "One kind of AI call over the eight weeks up to one",
  request: { params, query },
  responses: {
    400: errorResponse("invalid_request: week, for no day"),
    200: {
      description: "Its figures, each week's score, what was approved meanwhile, and its scorecard, the worst first",
      ...json(
        z
          .object({
            ...weekShown,
            ...kindShown,
            figures: FiguresOrNull,
            weeks: z.array(z.object({ week: z.iso.date(), score: CountOrNull, answered: Count }).strict()),
            approved: z.array(z.object({ on: z.iso.date(), by: z.string(), changes: z.array(ChangeSchema) }).strict()),
            lines: z.array(
              z
                .object({ question: z.string(), ...YesOf.shape, was: z.union([YesOf, z.null()]) })
                .strict()
                .openapi({ description: "How often it was a yes, of the calls it could be told on." }),
            ),
          })
          .strict()
          .openapi("CallKindWeeks"),
      ),
    },
    404: errorResponse("not_found: there is no such kind of the caller's teams"),
  },
});

/** The week asked, never one to come. */
function weekAsked(c: Ops, day: string | undefined): { week: string; this_week: string } {
  const now = thisWeek(c.var.deps.now());
  const asked = day === undefined ? addDays(now, -7) : weekOf(day);
  return { week: asked > now ? now : asked, this_week: now };
}

export function registerOpsCallWeeks(app: App): void {
  app.openapi(weekRoute, async (c) => {
    const { week: day, city } = c.req.valid("query");
    const asked = weekAsked(c, day);
    const seen = await teamsRead(c, city);
    const { kinds, sentence } = await callWeek(c.env.DB, seen, { week: asked.week, now: c.var.deps.now() });
    return c.json({ ...asked, kinds: [...kinds], sentence }, 200);
  });

  app.openapi(kindRoute, async (c) => {
    const { week: day, city } = c.req.valid("query");
    const asked = weekAsked(c, day);
    const seen = await teamsRead(c, city);
    const found = await kindWeeks(c.env.DB, seen, { id: c.req.valid("param").kind, week: asked.week });
    if (found === null) return refuse(c, "not_found");
    const approved = found.approved.map(({ on, by, changes }) => ({
      ...{ on, by },
      changes: changes.map((change) =>
        "name" in change ? { part: change.part, name: change.name, how: change.how } : change,
      ),
    }));
    return c.json({ ...asked, ...found, approved }, 200);
  });
}
