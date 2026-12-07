import { env, WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { createApp } from "./app.ts";
import type { App } from "./http/context.ts";
import { ENABLED_SURFACES, type Surface } from "./config/environments.ts";
import { productionDependencies, type Dependencies } from "./dependencies.ts";
import { alertIfForgotten, MAINTENANCE_RETRY_SECONDS, maintenanceUnderWay } from "./domain/platform/maintenance.ts";
import { createCachedIdentityCheck, validateStaticConfig } from "./guard.ts";
import { byHost } from "./http/surfaces.ts";
import { meterDatabase, usageFields } from "./lib/d1-meter.ts";
import { createLogger, type Logger } from "./log.ts";
import { createErrorTracker, releaseOf } from "./providers/error-tracking.ts";
import { pingHeartbeat } from "./providers/heartbeat.ts";
import { handleCrmSyncBatch } from "./queues/crm-sync.ts";
import { handleMessagingBatch } from "./queues/messaging.ts";
import { handleRenderBatch } from "./queues/render.ts";
import { handleRazorpayBatch } from "./queues/razorpay.ts";
import { handleDeadLetters } from "./queues/dead-letters.ts";
import { CRON_JOBS } from "./scheduled/cron.ts";
import { runCron } from "./scheduled/cron-runner.ts";
import { jobsDue, pingsWhenWell } from "./scheduled/schedule.ts";
import { warehouseFor } from "./providers/warehouse/index.ts";
import { copyNight } from "./workflows/analytics-copy.ts";
import { backUp } from "./workflows/backup.ts";

// Runs at module load. A Worker without a valid ENVIRONMENT, missing a secret
// its providers need, or in production with a stub provider, throws here:
// Cloudflare rejects the upload and wrangler dev refuses to start.
const config = validateStaticConfig(env as unknown as Record<string, unknown>);

const makeDependencies = productionDependencies(config);
// The commit the bundle was built from, defined at upload (scripts/lib/release.ts); undeclared locally and in tests.
declare const BUILD_SHA: string | undefined;
/** Where error lines are reported, while SENTRY_DSN is set: one tracker for the isolate, its sends counted together. */
const errors =
  config.settings.sentryDsn === null
    ? null
    : createErrorTracker({
        dsn: config.settings.sentryDsn,
        environment: config.environment,
        release: releaseOf(env.CF_VERSION_METADATA, typeof BUILD_SHA === "string" ? BUILD_SHA : null),
        fetch: (input, init) => fetch(input, init),
        now: () => new Date(),
      });
/** One app per switched-on surface, chosen by the request's host (docs/decisions/0026). */
const apps = new Map<Surface, App>(
  ENABLED_SURFACES[config.environment].map((surface) => [
    surface,
    createApp(config, makeDependencies, surface, errors),
  ]),
);
const checkIdentity = createCachedIdentityCheck();
const BASE_FIELDS = { worker: "mm-api", environment: config.environment };

/**
 * A queue batch's or cron run's logger, whose error lines go to the tracker, kept alive by the run's waitUntil.
 * Cloudflare always passes the run's context; a test that calls the handler itself may leave it out.
 */
function runLogger(fields: Record<string, string>, ctx: ExecutionContext | undefined): Logger {
  const sink = errors?.sink({
    waitUntil: (sending) => {
      ctx?.waitUntil(sending);
    },
    log: () => log,
  });
  const log = createLogger({ ...BASE_FIELDS, ...fields }, sink);
  return log;
}

/** A step slower than this is logged, to find where a stalled consumer run spends its time. */
const SLOW_STEP_MS = 2_000;

/** Queue consumers and the sweeper refuse to touch a database that is not this environment's. */
async function assertOwnDatabase(db: D1Database): Promise<void> {
  const identity = await checkIdentity(db, config.environment);
  if (identity.state !== "ok") throw new Error(`database identity check failed: ${identity.state}`);
}

/** Whether the cron stands still this run for maintenance, which ops are told of once it has gone on too long. */
async function cronHeldForMaintenance(workerEnv: Env, log: Logger): Promise<boolean> {
  const maintenance = await maintenanceUnderWay(workerEnv.DB);
  if (maintenance === null) return false;
  log.warn("cron_stopped_for_maintenance", { since: maintenance.startedAt });
  const deps = makeDependencies(workerEnv, log, "background");
  await alertIfForgotten(maintenance, deps.alertOnce, deps.now());
  return true;
}

/** Whether a queue batch waits out maintenance, to be delivered again a few minutes later. */
async function batchHeldForMaintenance(batch: MessageBatch, db: D1Database, log: Logger): Promise<boolean> {
  if ((await maintenanceUnderWay(db)) === null) return false;
  log.warn("queue_stopped_for_maintenance", { messages: batch.messages.length });
  batch.retryAll({ delaySeconds: MAINTENANCE_RETRY_SECONDS });
  return true;
}

/** Each queue's consumer, by how the queue's name begins in every environment (wrangler.jsonc). */
const QUEUE_CONSUMERS: readonly {
  readonly prefix: string;
  readonly consume: (batch: MessageBatch, workerEnv: Env, deps: Dependencies, log: Logger) => Promise<void>;
}[] = [
  {
    prefix: "mm-crm-sync-",
    consume: (batch, workerEnv, deps, log) => handleCrmSyncBatch(batch, workerEnv.DB, deps, log),
  },
  {
    prefix: "mm-render-",
    consume: (batch, workerEnv, deps, log) =>
      handleRenderBatch({
        batch,
        env: workerEnv,
        deps,
        log,
        options: {
          resultRetentionDays: config.settings.tryon.resultRetentionDays,
          messagingSettings: config.settings.messaging,
        },
      }),
  },
  {
    prefix: "mm-messaging-",
    consume: (batch, workerEnv, deps, log) => handleMessagingBatch({ batch, db: workerEnv.DB, config, deps, log }),
  },
  {
    prefix: "mm-razorpay-",
    consume: (batch, workerEnv, deps, log) => handleRazorpayBatch({ batch, env: workerEnv, config, deps, log }),
  },
  {
    prefix: "mm-dead-letters-",
    consume: (batch, _workerEnv, deps, log) => handleDeadLetters(batch, deps, log),
  },
];

/** Hands a batch to its queue's consumer, once the database is this environment's and no maintenance is under way. */
async function consumeBatch(batch: MessageBatch, workerEnv: Env, log: Logger): Promise<void> {
  const started = Date.now();
  await assertOwnDatabase(workerEnv.DB); // throwing leaves the messages for a retry
  // Consumer runs have stalled for minutes before their first outside call (docs/decisions/0012).
  const identityMs = Date.now() - started;
  if (identityMs > SLOW_STEP_MS) log.warn("slow_step", { step: "database_identity", duration_ms: identityMs });
  if (await batchHeldForMaintenance(batch, workerEnv.DB, log)) return;
  const consumer = QUEUE_CONSUMERS.find((each) => batch.queue.startsWith(each.prefix));
  if (consumer === undefined) {
    log.error("unknown_queue", { queue: batch.queue });
    batch.retryAll();
    return;
  }
  await consumer.consume(batch, workerEnv, makeDependencies(workerEnv, log, "background"), log);
}

export default {
  fetch: byHost(apps, config.environment),

  /** Each batch ends with one line saying what it cost D1, whether it was consumed or threw. */
  async queue(batch, workerEnv, ctx?: ExecutionContext) {
    const log = runLogger({ queue: batch.queue }, ctx);
    const started = Date.now();
    const meter = meterDatabase(workerEnv.DB);
    try {
      await consumeBatch(batch, { ...workerEnv, DB: meter.db }, log);
    } finally {
      log.info("queue_batch", {
        messages: batch.messages.length,
        duration_ms: Date.now() - started,
        ...usageFields(meter.usage()),
      });
    }
  },

  async scheduled(controller, workerEnv, ctx?: ExecutionContext) {
    const log = runLogger({ job: "cron" }, ctx);
    const meter = meterDatabase(workerEnv.DB);
    const meteredEnv = { ...workerEnv, DB: meter.db };
    try {
      await assertOwnDatabase(meteredEnv.DB);
    } catch (error) {
      // A database that is not this environment's is never written, so the outside monitor is told instead.
      log.error("cron_database_not_ours", { error });
      await pingHeartbeat({ url: config.settings.heartbeatUrl, fetch, log }, [
        "the database is not this environment's",
      ]);
      throw error;
    }
    if (await cronHeldForMaintenance(meteredEnv, log)) return;
    const deps = makeDependencies(meteredEnv, log, "background");
    const { cron, scheduledTime } = controller;
    const run = { env: meteredEnv, deps, config, log, meter };
    await runCron(jobsDue(CRON_JOBS, cron, scheduledTime), run, pingsWhenWell(cron, scheduledTime));
  },
} satisfies ExportedHandler<Env>;

/**
 * A Workflow's run: on this environment's own database only, its errors reported as the cron's are, each send kept
 * alive by the run's own context.
 */
async function workflowRun(workerEnv: Env, name: string, ctx: ExecutionContext) {
  await assertOwnDatabase(workerEnv.DB);
  const log = runLogger({ job: name }, ctx);
  return { env: workerEnv, config, deps: makeDependencies(workerEnv, log, "background") };
}

/** The nightly reporting copy, a step for each part of the night (src/workflows/analytics-copy.ts). */
export class AnalyticsCopy extends WorkflowEntrypoint<Env, { readonly date: string }> {
  override async run(event: WorkflowEvent<{ readonly date: string }>, step: WorkflowStep): Promise<void> {
    const run = await workflowRun(this.env, "analytics_copy", this.ctx);
    const warehouse = () =>
      warehouseFor(config.providers.ANALYTICS_PROVIDER, this.env.ANALYTICS_DB?.connectionString ?? null);
    await copyNight(step, { ...run, warehouse }, event.payload.date);
  }
}

/** The weekly backup, a step for each table (src/workflows/backup.ts). */
export class WeeklyBackup extends WorkflowEntrypoint<Env, { readonly date: string }> {
  override async run(event: WorkflowEvent<{ readonly date: string }>, step: WorkflowStep): Promise<void> {
    await backUp(step, await workflowRun(this.env, "backup", this.ctx), event.payload.date);
  }
}
