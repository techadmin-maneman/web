// The questions before a visit, answered in the app (docs/decisions/0385-the-questions-before-a-visit.md): what is left
// to ask is GET /api/me's `questions`. The answers are health information and go to the client's hair profile alone: no
// log, audit entry or queue carries a word of them.

import { z } from "@hono/zod-openapi";
import { recordFromClient } from "../../domain/clients/hair-profiles.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientRoute, signedIn } from "../../http/session-routes.ts";
import { historyProblems } from "../../policy/hair-profile.ts";
import { answersShape } from "../schemas/hair-questions.ts";

const HairAnswersSchema = z.object(answersShape).strict().openapi("HairAnswers");

const answerRoute = clientRoute({
  method: "post",
  path: "/api/me/hair-questions",
  summary: "Answer the questions before a visit",
  description:
    "Fills in what the client's hair profile does not have, as a new version. What we have already is kept, and once " +
    "they have answered, a second answer changes nothing.",
  request: { body: { required: true, ...json(HairAnswersSchema) } },
  responses: {
    204: { description: "Recorded, or we had the answers already" },
    400: errorResponse("invalid_request: see error.fields"),
    ...signedIn,
  },
});

export function registerClientHairQuestions(app: App): void {
  app.openapi(answerRoute, async (c) => {
    const { norwood_stage: stage, remedies, skin_and_allergies: skinAndAllergies } = c.req.valid("json");
    const now = c.var.deps.now();
    const said = { remedies, transplant_year: null, skin_and_allergies: skinAndAllergies };
    const problems = historyProblems(said, now);
    if (problems.length > 0) return refuse(c, "invalid_request", problems);

    const { subjectId } = clientOf(c);
    await recordFromClient(c.env.DB, subjectId, { stage, remedies, skinAndAllergies }, now);
    return c.body(null, 204);
  });
}
