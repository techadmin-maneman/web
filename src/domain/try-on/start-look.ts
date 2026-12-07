// A claimed try-on's look put on its way (docs/decisions/0014-try-on-api.md): one look per number, within the day's ceiling
// on renders. From the site (src/routes/public/tryon-generate.ts), or our form inside WhatsApp (./whatsapp-look.ts).

import type { Settings } from "../../config/settings.ts";
import type { Logger } from "../../log.ts";
import type { Alert } from "../../providers/alerts.ts";
import { withinCeiling } from "../platform/ceilings.ts";
import { enqueue } from "../platform/enqueue.ts";
import { failJob, type RenderChoice } from "./tryon.ts";

export interface StartContext {
  readonly db: D1Database;
  readonly renderQueue: Queue;
  readonly settings: Settings;
  readonly alert: Alert;
  readonly log: Logger;
  readonly requestId: string;
  readonly now: Date;
}

/**
 * Asks for a job's look: "queued"; "busy", where the day's renders are spent, which fails the job; or "not_queued", where
 * it was asked for already, or the number has had a look since `since`. That is read in the statement that queues it, so
 * jobs claimed together cannot each start one.
 */
export async function startLook(
  context: StartContext,
  jobId: string,
  { preset }: RenderChoice,
  since: Date,
): Promise<"queued" | "busy" | "not_queued"> {
  const { db, renderQueue, settings, alert, log, requestId, now } = context;
  const queued = await db
    .prepare(
      `UPDATE tryon_jobs SET preset = ?2, state = 'queued'
       WHERE id = ?1 AND state = 'awaiting_upload' AND uploaded_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM tryon_jobs other WHERE other.person_id = tryon_jobs.person_id
           AND other.id <> ?1 AND other.claimed_at >= ?3 AND other.preset IS NOT NULL
           AND other.state NOT IN ('awaiting_upload', 'failed'))
       RETURNING id`,
    )
    .bind(jobId, preset, since.toISOString())
    .first();
  if (queued === null) return "not_queued";
  if (!(await withinCeiling(db, alert, "render", { now, settings }))) {
    await failJob({ db, jobId, code: "busy", detail: null, now });
    return "busy";
  }
  await enqueue(renderQueue, { job_id: jobId, request_id: requestId }, { log, ifLost: "sweeper" });
  log.info("tryon_render_queued", { job_id: jobId, preset });
  return "queued";
}
