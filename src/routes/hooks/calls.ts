// The webhook of whoever places our calls (docs/decisions/0441-calls-in-the-flows.md). It proves itself by our own token,
// and only says which call there is news of: the minute's job reads that call back from the provider
// (src/domain/calls/placing-calls.ts), so nothing posted here is taken on its word. One lost is read on the job's timer.

import { createRoute } from "@hono/zod-openapi";
import { newsOfCall } from "../../domain/calls/calls.ts";
import { webhookRefused, webhookTaken } from "../../domain/platform/hook-alerts.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { bearerToken } from "../../http/inbound-context.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import { secretsMatch } from "../../lib/hash.ts";

const callsHookRoute = createRoute({
  method: "post",
  path: "/api/hooks/calls",
  summary: "The calling provider's webhook: there is news of a call",
  description: 'The token as "Authorization: Bearer <token>"',
  responses: {
    204: { description: "Taken, or ignored. Either way it need not be sent again" },
    401: errorResponse("unauthorized: the token is wrong"),
    404: errorResponse("not_found: nobody places calls, or the webhook has no CALLING_WEBHOOK_TOKEN"),
  },
});

/** The longest body read: one holds a call's transcript. */
const MAX_BODY_BYTES = 1024 * 1024;

function read(bytes: Uint8Array | null): unknown {
  try {
    return bytes === null ? null : JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export function registerCallsHook(app: App): void {
  app.openapi(callsHookRoute, async (c) => {
    const { log, config, deps } = c.var;
    const expected = config.settings.calling?.webhookToken ?? null;
    const { calling } = deps;
    if (expected === null || calling === null) return refuse(c, "not_found");
    if (!(await secretsMatch(bearerToken(c), expected))) {
      log.warn("calls_hook_unauthorized");
      await webhookRefused({ db: c.env.DB, alertOnce: deps.alertOnce, now: deps.now() }, "calls");
      return refuse(c, "unauthorized");
    }
    await webhookTaken(deps.resolveAlert, "calls");
    const body = read(await cappedBody(c.req.raw, MAX_BODY_BYTES));
    const news = body === null ? null : calling.newsOf(body);
    if (news === null) log.warn("calls_hook_unreadable");
    else log.info("calls_hook", { ours: await newsOfCall(c.env.DB, calling.name, news, deps.now()) });
    return c.body(null, 204);
  });
}
