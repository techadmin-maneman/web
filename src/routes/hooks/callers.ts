// The calling provider asking who is calling, as a call to us is taken (docs/decisions/0472-the-main-line-answered.md). Nobody
// else learns anything of anybody (src/http/calling-provider.ts). Whatever else goes wrong it has an answer with every name
// the agent's words use: it says nothing of what is said with one missing but where we are late.

import { createRoute, z } from "@hono/zod-openapi";
import { callRules, canPassToCare } from "../../domain/calls/call-rules.ts";
import { ourNumbers } from "../../domain/calls/our-numbers.ts";
import { NOT_KNOWN, whoIsCalling } from "../../domain/calls/who-is-calling.ts";
import { afterResponse } from "../../http/after-response.ts";
import { askedByProvider } from "../../http/calling-provider.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { careIsOn } from "../../policy/care-hours.ts";

const callersRoute = createRoute({
  method: "get",
  path: "/api/hooks/calls/caller",
  summary: "The calling provider asks who is calling us, before its agent speaks",
  description: 'The token as "Authorization: Bearer <token>"',
  responses: {
    200: {
      description: "What the agent is told, each by the name its words have it by",
      ...json(z.record(z.string(), z.string())),
    },
    401: errorResponse("unauthorized: the token is wrong, or it came from another address"),
    404: errorResponse("not_found: no provider asks who is calling, or there is no CALLING_WEBHOOK_TOKEN"),
  },
});

export function registerCallersHook(app: App): void {
  app.openapi(callersRoute, async (c) => {
    const asks = await askedByProvider(c, "caller");
    if (typeof asks === "string") return refuse(c, asks);
    const { calling, callers, now, late, isWithin, taken } = asks;
    const { log, config } = c.var;
    const db = c.env.DB;
    const nobodyKnown = () => c.json(callers.answer(NOT_KNOWN), 200);
    const asked = callers.read(c.req.query());
    if (asked === null) {
      log.warn("callers_hook_unreadable");
      return nobodyKnown();
    }
    // Not known in time, nothing is told of anybody.
    if (!(await isWithin("call_lookup"))) return nobodyKnown();
    const isCareThere = async () => {
      const [canPass, { careHours }] = await Promise.all([canPassToCare(db, calling.name), opsInputs(c)]);
      return canPass && careIsOn(now, careHours);
    };
    const isOurs = async () => ourNumbers(config.settings, await callRules(db));
    const { told, done } = whoIsCalling(
      { db, now, log, provider: calling.name, isSame: (one, other) => callers.isSame(one, other), isOurs, isCareThere },
      asked,
      late,
    );
    const answer = callers.answer(await told);
    await afterResponse(c, Promise.all([done, taken()]));
    return c.json(answer, 200);
  });
}
