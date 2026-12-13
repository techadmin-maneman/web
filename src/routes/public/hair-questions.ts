// POST /api/hair-questions: the questions before a visit, answered on the site's booked page
// (docs/decisions/0395-the-questions-once-booked.md). The signed token the booking's answer carried is the only key, so
// the route needs no Turnstile. The answers are health information and go to the client's hair profile alone: no log,
// audit entry or queue carries a word of them.

import { createRoute, z } from "@hono/zod-openapi";
import { recordFromClient } from "../../domain/clients/hair-profiles.ts";
import { answererOf } from "../../domain/visits/questions-token.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { historyProblems } from "../../policy/hair-profile.ts";
import { answersShape } from "../schemas/hair-questions.ts";

const BookedHairAnswersSchema = z
  .object({ token: z.string().min(1).max(600), ...answersShape })
  .strict()
  .openapi("BookedHairAnswers");

const answerRoute = createRoute({
  method: "post",
  path: "/api/hair-questions",
  summary: "Answer the questions before a visit, once booked on the site",
  description:
    "Fills in what the client's hair profile does not have, as a new version. What we have already is kept, and once " +
    "they have answered, a second answer changes nothing.",
  request: { body: { required: true, ...json(BookedHairAnswersSchema) } },
  responses: {
    204: { description: "Recorded, or we had the answers already" },
    400: errorResponse("invalid_request: see error.fields"),
    404: errorResponse("not_found: the token is not ours, or has expired"),
  },
});

export function registerHairQuestions(app: App): void {
  app.openapi(answerRoute, async (c) => {
    const { token, norwood_stage: stage, remedies, skin_and_allergies: skinAndAllergies } = c.req.valid("json");
    const now = c.var.deps.now();
    const said = { remedies, transplant_year: null, skin_and_allergies: skinAndAllergies };
    const problems = historyProblems(said, now);
    if (problems.length > 0) return refuse(c, "invalid_request", problems);

    const personId = await answererOf(c.env.DB, c.var.config.settings.tryon.linkSigningKey, token, now);
    if (personId === null) return refuse(c, "not_found");
    await recordFromClient(c.env.DB, personId, { stage, remedies, skinAndAllergies }, now);
    return c.body(null, 204);
  });
}
