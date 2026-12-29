// The one test call on staging, whose assistant only reads free times (docs/runbook/calls.md): asked with a token of its own,
// for nobody on record, so that what comes back, how soon and how often is seen in the logs. It books and changes nothing.

import { createRoute, z } from "@hono/zod-openapi";
import { CARE, timesOnCall, type TimesAnswer } from "../../domain/calls/demo-on-a-call.ts";
import { liveCall } from "../../domain/calls/whose-call.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { ANSWERED_WITHIN_MS } from "../../http/calling-provider.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { bearerToken } from "../../http/inbound-context.ts";
import { json } from "../../http/openapi.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import { secretsMatch } from "../../lib/hash.ts";
import { ITS_NAME, isItsAddress } from "../../providers/calling/bolna-heard.ts";
import { Answer, MAX_BODY_BYTES, read, TimesAsked } from "./call-bookings.ts";

const testRoute = createRoute({
  method: "post",
  path: "/api/hooks/calls/test-times",
  summary: "The one test call asks for free times, on staging alone",
  description:
    'The token as "Authorization: Bearer <token>". The body is { reference, pincode, day?, nth? }: nth 1 to 4 has the ' +
    "answer held back 0, 3, 6 and 12 seconds. Nothing is booked, and nobody's record is read.",
  responses: {
    200: { description: "As for the free times of a call", ...json(Answer) },
    401: errorResponse("unauthorized: the token is wrong"),
    404: errorResponse("not_found: there is no CALL_TEST_TOKEN, as anywhere but staging"),
  },
});

/** Which of its questions it is, as it came; null where it does not say. */
const Asked = TimesAsked.extend({
  nth: z
    .unknown()
    .optional()
    .transform((value) => (value === undefined || value === null ? null : String(value).slice(0, 10))),
});

const HELD_MS: ReadonlyMap<string | null, number> = new Map([
  ["2", 3_000],
  ["3", 6_000],
  ["4", 12_000],
]);
/** How long the answer to its `nth` question is held back, to see how long the provider waits. */
export const heldFor = (nth: string | null): number => HELD_MS.get(nth) ?? 0;

export function registerCallTestHook(app: App): void {
  app.openapi(testRoute, async (c) => {
    const { log, deps, cameAt: now } = c.var;
    const { settings } = c.var.config;
    const db = c.env.DB;
    if (settings.callTestToken === null) return refuse(c, "not_found");
    if (!(await secretsMatch(bearerToken(c), settings.callTestToken))) {
      log.warn("call_test_unauthorized");
      return refuse(c, "unauthorized");
    }
    const asked = read(Asked, await cappedBody(c.req.raw, MAX_BODY_BYTES));
    if (asked === null) {
      log.warn("call_test_unreadable");
      return c.json(CARE, 200);
    }
    const { reference, nth } = asked;
    // As a real question is worked out: counted, its call looked for, and the times read.
    const work = async (): Promise<TimesAnswer> => {
      if (!(await takeOne(db, "call_booking", "all", { now, settings }))) return CARE;
      await liveCall(db, { reference, provider: ITS_NAME, now });
      const nobody = { id: "", personId: null, began: now, mobileE164: null, books: "demo" } as const;
      return timesOnCall({ db, now, call: nobody }, asked);
    };
    const answer = await work().catch((error: unknown) => {
      log.error("call_test_failed", { error });
      return CARE;
    });
    const took = deps.now().getTime() - now.getTime();
    const which = { reference: reference.slice(0, 100), nth };
    log.info("call_test_asked", {
      ...{ ...which, came_to: answer.answer, took_ms: took, is_late: took > ANSWERED_WITHIN_MS },
      is_its_address: isItsAddress(c.req.header("CF-Connecting-IP") ?? null),
    });
    await new Promise((resolve) => setTimeout(resolve, heldFor(nth)));
    // Missing from the logs where the provider hung up on us meanwhile.
    log.info("call_test_answered", which);
    return c.json(answer, 200);
  });
}
