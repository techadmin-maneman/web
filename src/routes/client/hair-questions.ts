// The questions before a visit, answered in the app (docs/decisions/0385-the-questions-before-a-visit.md): what is left
// to ask is GET /api/me's `questions`. The answers are health information and go to the client's hair profile alone, and
// those of another brand's hair patch to its record: no log, audit entry or queue carries a word of them.

import { z } from "@hono/zod-openapi";
import { recordPatchAnswers } from "../../domain/clients/current-patch.ts";
import { recordFromClient } from "../../domain/clients/hair-profiles.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { clientRoute, signedIn } from "../../http/session-routes.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { monthsWorn } from "../../policy/current-patch.ts";
import { historyProblems } from "../../policy/hair-profile.ts";
import { answersShape, patchAnswersShape } from "../schemas/hair-questions.ts";

const HairAnswersSchema = z
  .object({ ...answersShape, ...patchAnswersShape })
  .strict()
  .openapi("HairAnswers");

const answerRoute = clientRoute({
  method: "post",
  path: "/api/me/hair-questions",
  summary: "Answer the questions before a visit",
  description:
    "Fills in what the client's hair profile does not have, as a new version, and what nobody has said of another " +
    "brand's hair patch they wear. What we have already is kept, and once they have answered, a second answer " +
    "changes nothing.",
  request: { body: { required: true, ...json(HairAnswersSchema) } },
  responses: {
    204: { description: "Recorded, or we had the answers already" },
    400: errorResponse("invalid_request: see error.fields"),
    ...signedIn,
  },
});

/** What they say of their hair patch that has not happened yet. */
function stillToCome(patch: z.infer<typeof HairAnswersSchema>["hair_patch"], today: string): string[] {
  const fitted = (patch?.fitted_month ?? "") > today.slice(0, 7) ? ["hair_patch.fitted_month"] : [];
  const serviced = (patch?.last_service_date ?? "") > today ? ["hair_patch.last_service_date"] : [];
  return [...fitted, ...serviced];
}

export function registerClientHairQuestions(app: App): void {
  app.openapi(answerRoute, async (c) => {
    const body = c.req.valid("json");
    const { norwood_stage: stage, remedies, skin_and_allergies: skinAndAllergies, hair_patch: patch } = body;
    const now = c.var.deps.now();
    const said = { remedies, transplant_year: null, skin_and_allergies: skinAndAllergies };
    const problems = [...historyProblems(said, now), ...stillToCome(patch, indiaDate(now))];
    if (problems.length > 0) return refuse(c, "invalid_request", problems);

    const { subjectId } = clientOf(c);
    await recordFromClient(c.env.DB, subjectId, { stage, remedies, skinAndAllergies }, now);
    if (patch !== undefined) {
      const worn = monthsWorn((await opsInputs(c)).patchWear);
      await recordPatchAnswers(c.env.DB, { personId: subjectId, said: patch, worn, now });
    }
    return c.body(null, 204);
  });
}
