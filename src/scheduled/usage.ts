// The cron's PostHog jobs (docs/posthog/DESIGN.md): the milestones from our own records, sent each run under each
// client's key, with their facts; each night, the facts of each client whose facts changed; and each quarter hour,
// the clients PostHog is to forget; and each hour, the cohorts Growth marked for the console that PostHog has calculated
// again.

import { syncCohorts } from "../domain/analytics/usage-cohorts.ts";
import { sendChangedFacts } from "../domain/analytics/usage-facts.ts";
import { forgetUsagePeople } from "../domain/analytics/usage-forget.ts";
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

async function usageFactsJob({ env, deps, config, log, budget, inputs }: CronContext): Promise<void> {
  const platform = createUsagePlatform(config.providers, config.settings.usage, { fetch: deps.fetch, log });
  if (platform === null) return;
  await sendChangedFacts(env.DB, platform, { now: deps.now(), budget, log, inputs: await inputs() });
}

async function usageForgetJob({ env, deps, config, log, budget }: CronContext): Promise<void> {
  const platform = createUsagePlatform(config.providers, config.settings.usage, { fetch: deps.fetch, log });
  if (platform === null) return;
  await forgetUsagePeople(env.DB, platform, {
    now: deps.now(),
    budget,
    log,
    alerts: { alertOnce: deps.alertOnce, resolveAlert: deps.resolveAlert },
  });
}

async function usageCohortsJob({ env, deps, config, log, budget }: CronContext): Promise<void> {
  const platform = createUsagePlatform(config.providers, config.settings.usage, { fetch: deps.fetch, log });
  if (platform === null) return;
  await syncCohorts(env.DB, platform, { now: deps.now(), budget, log });
}

export const USAGE_JOBS: readonly CronJob[] = [
  { name: "usage_events", needs: "usage", every: 5, at: 1, run: usageEventsJob },
  // At 4 am, India's time, when the day's stages and standings have turned.
  { name: "usage_facts", needs: "usage", every: 60, at: 23, slot: { hour: 4 }, run: usageFactsJob },
  { name: "usage_forget", needs: "usage", every: 15, at: 7, run: usageForgetJob },
  { name: "usage_cohorts", needs: "usage", every: 60, at: 41, run: usageCohortsJob },
];
