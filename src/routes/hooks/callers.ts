// The calling provider asking who is calling, as a call to us is taken (docs/decisions/0472-the-main-line-answered.md). It proves
// itself by our token and by the addresses it says it asks from, and every refusal is the same whatever is asked, so
// nobody else learns anything of anybody. Whatever else goes wrong it has an answer with every name the agent's
// words use: it says nothing of what is said with one missing but where we are late.

import { createRoute, z } from "@hono/zod-openapi";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { callRules, canPassToCare } from "../../domain/calls/call-rules.ts";
import { ourNumbers } from "../../domain/calls/our-numbers.ts";
import { NOT_KNOWN, whoIsCalling } from "../../domain/calls/who-is-calling.ts";
import { webhookRefused, webhookTaken } from "../../domain/platform/hook-alerts.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { afterResponse } from "../../http/after-response.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { bearerToken } from "../../http/inbound-context.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { secretsMatch } from "../../lib/hash.ts";
import { careIsOn } from "../../policy/care-hours.ts";

/** The provider waits three seconds, the way there and back among them. */
const ANSWERED_WITHIN_MS = 1800;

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

const after = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function registerCallersHook(app: App): void {
  app.openapi(callersRoute, async (c) => {
    const { log, config, deps } = c.var;
    const { settings } = config;
    const token = settings.calling?.webhookToken ?? null;
    const { calling } = deps;
    const callers = calling?.callers;
    if (token === null || calling === null || callers === undefined) return refuse(c, "not_found");
    const [db, now, late] = [c.env.DB, deps.now(), after(ANSWERED_WITHIN_MS)];
    if (!(await secretsMatch(bearerToken(c), token))) {
      log.warn("callers_hook_unauthorized");
      await webhookRefused({ db, alertOnce: deps.alertOnce, now }, "calls");
      return refuse(c, "unauthorized");
    }
    const askedFrom = c.req.header("CF-Connecting-IP") ?? null;
    if (!callers.isItsAddress(askedFrom)) {
      log.warn("callers_hook_other_address", { asked_from: askedFrom });
      await deps.alertOnce({ key: "call_lookup_address", message: ALERT_WORDS.call_lookup_address() });
      return refuse(c, "unauthorized");
    }
    const nobodyKnown = () => c.json(callers.answer(NOT_KNOWN), 200);
    const asked = callers.read(c.req.query());
    if (asked === null) {
      log.warn("callers_hook_unreadable");
      return nobodyKnown();
    }
    // Not known in time, nothing is told of anybody.
    const within = takeOne(db, "call_lookup", "all", { now, settings }).catch((error: unknown) => {
      log.error("callers_hook_not_counted", { error });
      return true;
    });
    if (!(await Promise.race([within, late.then(() => true)]))) {
      log.warn("callers_hook_too_often");
      return nobodyKnown();
    }
    const isCareThere = async () => {
      const [canPass, { careHours }] = await Promise.all([canPassToCare(db, calling.name), opsInputs(c)]);
      return canPass && careIsOn(now, careHours);
    };
    const isOurs = async () => ourNumbers(settings, await callRules(db));
    const { told, done } = whoIsCalling(
      { db, now, log, provider: calling.name, isSame: callers.isSame, isOurs, isCareThere },
      asked,
      late,
    );
    const answer = callers.answer(await told);
    const taken = webhookTaken(deps.resolveAlert, "calls").catch((error: unknown) => {
      log.error("callers_hook_alert_not_closed", { error });
    });
    await afterResponse(c, Promise.all([done, taken]));
    return c.json(answer, 200);
  });
}
