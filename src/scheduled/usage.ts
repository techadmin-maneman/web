// The cron's PostHog jobs (docs/posthog/DESIGN.md): each run, the milestones from our own records, with the client's
// facts, and the facts of clients newly keyed; each night, the facts that changed; each quarter hour, the clients
// PostHog is to forget; and each hour, the cohorts Growth marked for the console (ADR 0366).

import { syncCohorts } from "../domain/analytics/usage-cohorts.ts";
import { sendChangedFacts, sendNewFacts } from "../domain/analytics/usage-facts.ts";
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

/** A pass of the clients' facts: every one changed, or the newly keyed alone. */
const factsJob =
  (pass: typeof sendChangedFacts) =>
  async ({ env, deps, config, log, budget, inputs }: CronContext): Promise<void> => {
    const platform = createUsagePlatform(config.providers, config.settings.usage, { fetch: deps.fetch, log });
    if (platform === null) return;
    await pass(env.DB, platform, { now: deps.now(), budget, log, inputs: await inputs() });
  };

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
  // A client found in PostHog by name the day they come, not the morning after.
  { name: "usage_new_facts", needs: "usage", every: 5, at: 3, run: factsJob(sendNewFacts) },
  // At 4 am, India's time, when the day's stages and standings have turned.
  { name: "usage_facts", needs: "usage", every: 60, at: 23, slot: { hour: 4 }, run: factsJob(sendChangedFacts) },
  { name: "usage_forget", needs: "usage", every: 15, at: 7, run: usageForgetJob },
  { name: "usage_cohorts", needs: "usage", every: 60, at: 41, run: usageCohortsJob },
];
