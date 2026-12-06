// The cron's PostHog job (docs/posthog/DESIGN.md): the milestones from our own records, sent each run under each
// client's key, with their facts.

import { sendUsageEvents } from "../domain/analytics/usage-sends.ts";
import { createUsagePlatform } from "../providers/posthog/index.ts";
import type { CronContext, CronJob } from "./cron.ts";

async function usageEventsJob({ env, deps, config, log, budget, inputs }: CronContext): Promise<void> {
  const platform = createUsagePlatform(config.providers, config.settings.usage, { fetch: deps.fetch, log });
  const secret = config.settings.analytics.clientKeySecret;
  // With no project or no key secret nothing can be sent: the milestones wait.
  if (platform === null || secret === null) return;
  await sendUsageEvents(env.DB, platform, {
    now: deps.now(),
    budget,
    log,
    secret,
    inputs: await inputs(),
    alerts: { alertOnce: deps.alertOnce, resolveAlert: deps.resolveAlert },
  });
}

export const USAGE_JOBS: readonly CronJob[] = [
  { name: "usage_events", needs: "usage", every: 5, at: 1, run: usageEventsJob },
];
