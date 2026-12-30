// What the calling provider asks us during a call (src/routes/hooks/callers.ts, src/routes/hooks/call-bookings.ts). It proves
// itself by our token and by the addresses it says it asks from, and every refusal is the same whatever is asked.

import type { Context } from "hono";
import { ALERT_WORDS } from "../config/alert-words.ts";
import { webhookRefused, webhookTaken } from "../domain/platform/hook-alerts.ts";
import { takeOne } from "../domain/sign-in/rate-limit.ts";
import { secretsMatch } from "../lib/hash.ts";
import type { CallerLookup, CallingProvider } from "../providers/calling/index.ts";
import type { AppEnv } from "./context.ts";
import { bearerToken } from "./inbound-context.ts";

/**
 * How long each may take from when it came in, the way there and back beside it: the provider waits three seconds as a call
 * comes in, and ten for a tool.
 */
export const ANSWERED_WITHIN_MS = { caller: 1_800, tool: 6_000 } as const;
const after = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface ProviderAsks {
  readonly calling: CallingProvider;
  readonly callers: CallerLookup;
  readonly now: Date;
  /** Done once an answer can wait no longer. */
  readonly late: Promise<void>;
  /** Whether it has asked no more than it may in an hour, on the call `of` or on all. Not counted, or not in time, stops nobody. */
  readonly isWithin: (limit: "call_lookup" | "call_booking" | "call_booking:call", of?: string) => Promise<boolean>;
  /** Closes the alert of refused questions; it never throws. */
  readonly taken: () => Promise<void>;
}

/** The provider asking, of a caller or by a tool, or why it is refused. */
export async function askedByProvider(
  c: Context<AppEnv>,
  asks: keyof typeof ANSWERED_WITHIN_MS,
): Promise<ProviderAsks | "not_found" | "unauthorized"> {
  const { log, config, deps } = c.var;
  const { settings } = config;
  const token = settings.calling?.webhookToken ?? null;
  const { calling } = deps;
  const callers = calling?.callers;
  if (token === null || calling === null || callers === undefined) return "not_found";
  const [db, now] = [c.env.DB, c.var.cameAt];
  const late = after(ANSWERED_WITHIN_MS[asks] - (deps.now().getTime() - now.getTime()));
  if (!(await secretsMatch(bearerToken(c), token))) {
    log.warn("callers_hook_unauthorized");
    await webhookRefused({ db, alertOnce: deps.alertOnce, now }, "calls");
    return "unauthorized";
  }
  const askedFrom = c.req.header("CF-Connecting-IP") ?? null;
  if (!callers.isItsAddress(askedFrom)) {
    log.warn("callers_hook_other_address", { asked_from: askedFrom });
    await deps.alertOnce({ key: "call_lookup_address", message: ALERT_WORDS.call_lookup_address() });
    return "unauthorized";
  }
  return {
    ...{ calling, callers, now, late },
    isWithin: async (limit, of = "all") => {
      const within = takeOne(db, limit, of, { now, settings }).catch((error: unknown) => {
        log.error("callers_hook_not_counted", { error });
        return true;
      });
      const isWithin = await Promise.race([within, late.then(() => true)]);
      if (!isWithin) log.warn("callers_hook_too_often", { limit });
      return isWithin;
    },
    taken: () =>
      webhookTaken(deps.resolveAlert, "calls").catch((error: unknown) => {
        log.error("callers_hook_alert_not_closed", { error });
      }),
  };
}
