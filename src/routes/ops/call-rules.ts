// What ops set for the calls made to us (docs/decisions/0472-the-main-line-answered.md), behind Access: whom a caller is passed to,
// the number the assistant answers, and what it says while Care are away. Whoever manages the team that has that kind of
// call sets them, one at a time.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { callKind } from "../../domain/calls/call-kinds.ts";
import { callRules } from "../../domain/calls/call-rules.ts";
import { setCallRule } from "../../domain/calls/setting-call-rules.ts";
import { ourNumbers } from "../../domain/calls/our-numbers.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { wouldPermit } from "../../http/staff-access.ts";
import { ANSWERS_OUR_LINE, managingKindsOf } from "../../policy/call-kinds.ts";
import { CALL_RULE_KEYS, callRuleKept } from "../../policy/call-rules.ts";

const NumberOrNull = z.union([z.string(), z.null()]);
const RulesSchema = z
  .object({
    rules: z
      .object({
        care_number: NumberOrNull.openapi({ description: "Null until it is set: nobody is passed to Care." }),
        line_number: NumberOrNull.openapi({ description: "Null until it is set: the assistant answers no call." }),
        away_en: z.string(),
        away_hi: z.string(),
      })
      .strict(),
    care_hours: z.object({ opens: z.number().int(), closes: z.number().int() }).strict().openapi({
      description: "When Care are on, in minutes past midnight in India. They are set with the Care rules.",
    }),
    mine: z.boolean().openapi({ description: "Whether the caller may set them." }),
  })
  .strict()
  .openapi("CallRules");
const answer = { description: "The rules as they now stand", ...json(RulesSchema) };

const PATH = "/api/call-rules";
const readRoute = opsRoute({
  method: "get",
  path: PATH,
  summary: "What is set for the calls made to us",
  responses: { 200: answer },
});

const setRoute = opsRoute({
  method: "patch",
  path: `${PATH}/{rule}`,
  summary: "Set one rule for the calls made to us, or empty a number",
  request: {
    params: z.object({ rule: z.enum(CALL_RULE_KEYS) }),
    body: {
      required: true,
      ...json(
        z
          .object({
            value: z
              .string()
              .max(2000)
              .openapi({ description: "A number whole, or empty for none; or the words said." }),
            was: NumberOrNull.openapi({ description: "What it was as the change was made." }),
          })
          .strict()
          .openapi("CallRuleSet"),
      ),
    },
  },
  responses: {
    200: answer,
    400: errorResponse(
      "invalid_request: fields has why: value.number, no whole number; value.our_number, one that leads back to the " +
        "assistant or that we answer already; or value with what is wrong with the words, as value.empty",
    ),
    403: errorResponse("not_permitted: another team has the calls made to us"),
    409: errorResponse("superseded: it was set since it was read"),
  },
});

type Ops = Context<AppEnv>;

const maySet = async (c: Ops): Promise<boolean> => {
  const kind = await callKind(c.env.DB, ANSWERS_OUR_LINE);
  return kind !== null && (await wouldPermit(c, managingKindsOf(kind.team)));
};

async function shown(c: Ops) {
  const [rules, { careHours }, mine] = await Promise.all([callRules(c.env.DB), opsInputs(c), maySet(c)]);
  return { rules, care_hours: { opens: careHours.opens, closes: careHours.closes }, mine };
}

export function registerOpsCallRules(app: App): void {
  app.openapi(readRoute, async (c) => c.json(await shown(c), 200));

  app.openapi(setRoute, async (c) => {
    if (!(await maySet(c))) return refuse(c, "not_permitted");
    const { rule: key } = c.req.valid("param");
    const { value, was } = c.req.valid("json");
    // Sent as it is already, it is itself and not another of ours.
    const others = { ...(await callRules(c.env.DB)), [key]: null };
    const kept = callRuleKept(key, value, ourNumbers(c.var.config.settings, others));
    if (kept.why !== null) return refuse(c, "invalid_request", [`value.${kept.why}`]);
    const { outcome } = await setCallRule(c.env.DB, { key, value: kept.value, was }, written(c));
    return outcome === "conflict" ? refuse(c, "superseded") : c.json(await shown(c), 200);
  });
}
