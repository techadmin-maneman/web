// The key a page measures a person under in PostHog (src/domain/analytics/usage-key.ts), handed out only where PostHog
// is on: where it is off, the reporting copy's secret may still be set, and no page is given a key.

import type { Context } from "hono";
import type { AppEnv } from "./context.ts";
import { usageKeyFor } from "../domain/analytics/usage-key.ts";

export function usageKeyOf(c: Context<AppEnv>, personId: string): Promise<string | null> {
  const { providers, settings } = c.var.config;
  const secret = providers.POSTHOG_PROVIDER === "none" ? null : settings.analytics.clientKeySecret;
  return usageKeyFor(c.env.DB, secret, personId, c.var.deps.now());
}
