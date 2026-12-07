// A look asked for in our form inside WhatsApp (docs/decisions/0379-the-try-on-inside-whatsapp.md): the photograph fetched from
// WhatsApp, opened and made the size the try-on takes, then all that the site's upload, gate and render do, in one go, for
// the number WhatsApp has proved. Nothing is kept of a photograph we cannot use.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import type { EnvironmentName } from "../../config/environments.ts";
import { WHATSAPP_FORM_NOTICES } from "../../config/notices-in-whatsapp.ts";
import type { PresetId } from "../../config/presets.ts";
import type { Settings } from "../../config/settings.ts";
import { MAX_SIDE_PX } from "../../config/tryon.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { openPhoto, type PhotoLock } from "../../lib/form-photo.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { inspectImage } from "../../lib/image-bytes.ts";
import type { Logger } from "../../log.ts";
import { LOOK_PHOTOS_FAILING_AFTER, LOOK_PHOTOS_FAILING_KEY } from "../../policy/alerts.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import { tryOnRuns } from "../../policy/tryon-delivery.ts";
import type { Alert } from "../../providers/alerts.ts";
import type { FormPhotos } from "../../providers/form-photos.ts";
import { touchForLead } from "../attribution/lead-touch.ts";
import { personWithMobile } from "../booking/form-person.ts";
import { mobileHashOf } from "../clients/number-codes.ts";
import { tryOnStopped, type AlertOnce, type ResolveAlert } from "../platform/alerts.ts";
import { withinCeiling } from "../platform/ceilings.ts";
import { enqueue } from "../platform/enqueue.ts";
import { putCounted } from "../platform/storage-meter.ts";
import { isSpent, takeOne, type CountedAt } from "../sign-in/rate-limit.ts";
import { copyKey } from "./kept-try-ons.ts";
import { checkCopy, checkPhoto } from "./photo.ts";
import { startLook } from "./start-look.ts";
import { lookSince, recordClaim, reserveJob } from "./tryon-claims.ts";
import { claimCopy, claimUpload, newUploadJob, releaseCopy, releaseUpload } from "./tryon-uploads.ts";
import { loadJob, type JobRow } from "./tryon.ts";

/**
 * Why there is no look: the number has had one, or is out of tries; the photograph is none we can use, or did not reach
 * us; or the try-on is busy, or stopped.
 */
export type LookStopped = "sent" | "on_its_way" | "too_many" | "photo" | "failed" | "busy" | "unavailable";

export interface WhatsappLookContext {
  readonly env: Pick<Env, "DB" | "UPLOADS" | "CLIENT_PHOTOS" | "RENDER_QUEUE" | "CRM_QUEUE">;
  readonly environment: EnvironmentName;
  readonly settings: Settings;
  readonly photos: FormPhotos;
  readonly alert: Alert;
  readonly alertOnce: AlertOnce;
  readonly resolveAlert: ResolveAlert;
  readonly log: Logger;
  readonly requestId: string;
  readonly now: Date;
  /** Days between one look and the next. */
  readonly lookDays: number;
  /** Runs work the answer need not wait for: WhatsApp waits ten seconds for it. */
  readonly later: (work: Promise<void>) => Promise<void>;
}

/** What is asked for: whose look, and which, from what photograph. */
export interface WhatsappLook {
  readonly mobileE164: string;
  readonly language: ChatLanguage;
  readonly name: string;
  readonly preset: PresetId;
  readonly photo: { readonly url: string; readonly lock: PhotoLock };
}

/** As the browser makes one on the site. */
const PHOTO = { longSide: MAX_SIDE_PX, quality: 90 } as const;
/** The small copy a client keeps: the same picture, more tightly packed. */
const COPY = { longSide: MAX_SIDE_PX, quality: 75 } as const;

/** The start of the days a number gets one look in. */
const windowStart = ({ now, lookDays }: Pick<WhatsappLookContext, "now" | "lookDays">): Date =>
  new Date(now.getTime() - lookDays * DAY_MS);

/** What a number may have of the try-on in a day: photographs looked at, looks asked for, and looks sent. */
const DAILY = ["tryon:form_photo:mobile", "tryon:claim:mobile", "message:result:mobile"] as const;

/** Whether the number is out of tries for the day. Counts nothing. */
export async function isOutOfTries(db: D1Database, mobileE164: string, at: CountedAt): Promise<boolean> {
  const number = await mobileHashOf(at.settings.ipHashSalt, mobileE164);
  const spent = await Promise.all(DAILY.map((scope) => isSpent(db, scope, number, at)));
  return spent.includes(true);
}

/** Why a number gets no look now; null where it does. */
export async function whyNoLook(
  context: Pick<WhatsappLookContext, "now" | "lookDays" | "settings"> & { readonly db: D1Database },
  mobileE164: string,
): Promise<"unavailable" | "sent" | "on_its_way" | "too_many" | null> {
  const { db, settings } = context;
  if (!tryOnRuns(settings.messaging, await tryOnStopped(db))) return "unavailable";
  const look = await lookSince(db, mobileE164, windowStart(context));
  if (look === null) return (await isOutOfTries(db, mobileE164, context)) ? "too_many" : null;
  return look.state === "ready" || look.state === "expired" ? "sent" : "on_its_way";
}

/** What asking for a look comes to while the number's is being made: null where it is the same look. */
async function whileMaking(context: WhatsappLookContext, look: WhatsappLook): Promise<LookStopped | null> {
  const made = await lookSince(context.env.DB, look.mobileE164, windowStart(context));
  return made?.preset === look.preset ? null : "on_its_way";
}

/** The photograph made a JPEG by Cloudflare Images; why not, with an alert where it keeps failing on real pictures. */
async function jpegOf(context: WhatsappLookContext, opened: Uint8Array): Promise<Uint8Array | "failed" | "photo"> {
  const { photos, alertOnce, resolveAlert } = context;
  const photo = await photos.jpeg(opened, PHOTO);
  if (photo !== null) {
    await resolveAlert(LOOK_PHOTOS_FAILING_KEY);
    return photo;
  }
  // A picture not made a JPEG is Images' fault, not the picture's.
  if (inspectImage(opened) === null) return "photo";
  const message = ALERT_WORDS.look_photos_failing({ times: LOOK_PHOTOS_FAILING_AFTER });
  await alertOnce({ key: LOOK_PHOTOS_FAILING_KEY, message, after: LOOK_PHOTOS_FAILING_AFTER });
  return "failed";
}

/** The photograph, as the try-on takes one; why not, where it did not reach us or is none we can use. */
async function photoOf(
  context: WhatsappLookContext,
  { url, lock }: WhatsappLook["photo"],
): Promise<Uint8Array | "failed" | "photo"> {
  const { photos, log } = context;
  const file = await photos.fetch(url);
  if (file === null) return "failed";
  const opened = await openPhoto(file, lock);
  if (opened === null) {
    log.warn("whatsapp_photo_unopened", { bytes: file.byteLength });
    return "failed";
  }
  const photo = await jpegOf(context, opened);
  return typeof photo === "string" || checkPhoto(photo).ok ? photo : "photo";
}

/** The job the photograph makes, its photograph stored. */
async function jobOf(context: WhatsappLookContext, look: WhatsappLook, photo: Uint8Array): Promise<JobRow> {
  const { env, now, requestId } = context;
  const id = crypto.randomUUID();
  await newUploadJob(env.DB, {
    id,
    now,
    noticeVersion: WHATSAPP_FORM_NOTICES[look.language].look.photo,
    ipHash: "",
    requestId,
    whatsappLanguage: look.language,
  });
  await claimUpload(env.DB, id, now);
  const job = await loadJob(env.DB, id);
  if (job === null) throw new Error("the job just made is gone");
  try {
    await env.UPLOADS.put(job.upload_key, photo, { httpMetadata: { contentType: "image/jpeg" } });
  } catch (error) {
    await releaseUpload(env.DB, id);
    throw error;
  }
  return job;
}

/** The small copy a client keeps as their before photo, kept where it can be: the look does without it. */
async function keepCopy({ env, photos, log }: WhatsappLookContext, jobId: string, photo: Uint8Array): Promise<void> {
  const key = copyKey(jobId);
  try {
    const copy = await photos.jpeg(photo, COPY);
    if (copy === null || !checkCopy(copy).ok || !(await claimCopy(env.DB, jobId, key))) return;
    try {
      await putCounted({ db: env.DB, bucket: env.CLIENT_PHOTOS, key, bytes: copy, contentType: "image/jpeg" });
    } catch (error) {
      await releaseCopy(env.DB, jobId);
      throw error;
    }
  } catch {
    log.warn("tryon_copy_unkept", { job_id: jobId });
  }
}

/** The gate: the person, their two consents, the lead and the message that will carry the look. */
async function claim(context: WhatsappLookContext, look: WhatsappLook, job: JobRow): Promise<void> {
  const { env, environment, requestId, log, now } = context;
  await reserveJob(env.DB, job.id, now);
  const leadId = await recordClaim(env.DB, {
    job,
    mobileE164: look.mobileE164,
    name: look.name,
    testRecord: testRecordAtCreation(environment, look.name),
    source: "whatsapp_try_on",
    gateNotice: WHATSAPP_FORM_NOTICES[look.language].look.gate,
    attribution: {},
    ga: null,
    visitorId: null,
    ipHash: null,
    requestId,
    now,
  });
  log.info("tryon_claimed", { lead_id: leadId, job_id: job.id });
  const personId = await personWithMobile(env.DB, look.mobileE164);
  if (personId !== null) {
    // The request is WhatsApp's own, so its address and browser say nothing of the client.
    const visit = { visitorId: null, userAgent: null, clientIp: null };
    await touchForLead(env.DB, { leadId, personId, visit, via: "whatsapp", attribution: {}, now }, log);
  }
  await enqueue(env.CRM_QUEUE, { lead_id: leadId, request_id: requestId }, { log, ifLost: "sweeper" });
}

/** Makes the look; why not, where it cannot. */
export async function makeWhatsappLook(context: WhatsappLookContext, look: WhatsappLook): Promise<LookStopped | null> {
  const { env, settings, alert } = context;
  const stopped = await whyNoLook({ ...context, db: env.DB }, look.mobileE164);
  if (stopped === "on_its_way") return whileMaking(context, look);
  if (stopped !== null) return stopped;
  const number = await mobileHashOf(settings.ipHashSalt, look.mobileE164);
  if (!(await takeOne(env.DB, "tryon:form_photo:mobile", number, context))) return "too_many";
  const photo = await photoOf(context, look.photo);
  if (typeof photo === "string") return photo;
  // A photograph that does not reach us, or that we cannot use, costs none of the day's uploads, and the number no try.
  if (!(await withinCeiling(env.DB, alert, "upload", context))) return "busy";
  if (!(await takeOne(env.DB, "tryon:claim:mobile", number, context))) return "too_many";
  const job = await jobOf(context, look, photo);
  await claim(context, look, job);
  const start = { ...context, db: env.DB, renderQueue: env.RENDER_QUEUE };
  const started = await startLook(start, job.id, { preset: look.preset }, windowStart(context));
  await context.later(keepCopy(context, job.id, photo));
  if (started === "busy") return "busy";
  return started === "queued" ? null : whileMaking(context, look);
}
