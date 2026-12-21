// The cron's attribution jobs (docs/decisions/0288-attribution-and-conversions.md): the conversions waiting, sent to
// each platform that is on; and each hour, old leads given their touches and what retention lets go of let go, and what
// our ads cost read from the ad accounts (docs/decisions/0400-ad-spend-from-the-ad-accounts.md).

import { letAttributionGo, touchOldLeads } from "../domain/attribution/backfill.ts";
import { sendAudiences } from "../domain/attribution/audiences.ts";
import { sendConversions } from "../domain/attribution/conversion-sends.ts";
import { sendSignals } from "../domain/attribution/retarget-signals.ts";
import { readSiteSessions } from "../domain/analytics/site-sessions.ts";
import { readAdSpend } from "../domain/money/ad-spend.ts";
import { PUBLIC_ORIGIN } from "../config/environments.ts";
import { createAdAccounts } from "../providers/ad-spend/index.ts";
import { createAudienceLists } from "../providers/audiences/index.ts";
import { createConversionPlatforms } from "../providers/conversions/index.ts";
import { createSignalPlatforms } from "../providers/retarget/index.ts";
import type { CronContext, CronJob } from "./cron.ts";

async function conversionsJob({ env, deps, config, log, budget }: CronContext): Promise<void> {
  const { sendsFrom } = config.settings.conversions;
  const platforms = createConversionPlatforms(config.providers, config.settings.conversions, {
    fetch: deps.fetch,
    log,
    now: deps.now,
  });
  await sendConversions(env.DB, platforms, {
    now: deps.now(),
    budget,
    log,
    alerts: { alertOnce: deps.alertOnce, resolveAlert: deps.resolveAlert },
    // The app's own bookings are told as made on the site's booking page: Meta knows the site, not the app.
    bookingPage: `${PUBLIC_ORIGIN[config.environment]}/book`,
    sendsFrom,
  });
}

/** The Converted clients lists' adds and removals, a job of their own so they never hold up a conversion (ADR 0355). */
async function audiencesJob({ env, deps, config, log, budget }: CronContext): Promise<void> {
  const lists = createAudienceLists(config.providers, config.settings.conversions, {
    fetch: deps.fetch,
    log,
    now: deps.now,
  });
  await sendAudiences(env.DB, lists, {
    now: deps.now(),
    budget,
    log,
    alerts: { alertOnce: deps.alertOnce, resolveAlert: deps.resolveAlert },
    sendsFrom: config.settings.conversions.sendsFrom,
  });
}

/** The try-on looks shared, for the retargeting audiences alone (ADR 0362): a job of their own, apart from the conversions. */
async function signalsJob({ env, deps, config, log, budget }: CronContext): Promise<void> {
  const platforms = createSignalPlatforms(config.providers, config.settings.conversions, { fetch: deps.fetch, log });
  await sendSignals(env.DB, platforms, {
    now: deps.now(),
    budget,
    log,
    alerts: { alertOnce: deps.alertOnce, resolveAlert: deps.resolveAlert },
    origin: PUBLIC_ORIGIN[config.environment],
  });
}

async function adSpendJob({ env, deps, config, log, budget }: CronContext): Promise<void> {
  const accounts = createAdAccounts(config.providers.AD_SPEND_PROVIDER, config.settings.adSpend, {
    fetch: deps.fetch,
    log,
    now: deps.now,
  });
  const told = { alertOnce: deps.alertOnce, resolveAlert: deps.resolveAlert };
  await readAdSpend(env.DB, { accounts, log, ...told }, budget, deps.now());
  await readSiteSessions(env.DB, { sessions: accounts.ga4, log, ...told }, budget, deps.now());
}

/** What retention lets go of goes first, so nothing an old lead holds can keep it. */
async function attributionUpkeepJob({ env, deps, log }: CronContext): Promise<void> {
  await letAttributionGo(env.DB, deps.now());
  const touched = await touchOldLeads(env.DB, log);
  if (touched > 0) log.info("old_leads_touched", { leads: touched });
}

/**
 * Each run's sends; the lists' own apart from them, in a minute no job calling Books or Razorpay shares, so they never
 * spend those jobs' calls; and each hour old leads touched and old touches let go, and the ads' cost read, in a minute
 * like the lists'.
 */
export const ATTRIBUTION_JOBS: readonly CronJob[] = [
  { name: "conversions", needs: "nothing", every: 5, at: 1, run: conversionsJob },
  { name: "audiences", needs: "nothing", every: 5, at: 0, run: audiencesJob },
  { name: "retarget_signals", needs: "nothing", every: 5, at: 1, run: signalsJob },
  { name: "attribution_upkeep", needs: "nothing", every: 60, at: 16, run: attributionUpkeepJob },
  { name: "ad_spend", needs: "nothing", every: 60, at: 10, run: adSpendJob },
];
