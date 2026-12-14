// A try-on claimed at the gate (docs/decisions/0014-try-on-api.md): the person, their two consents, the lead and the
// result message, written together; or, for a job its number claimed before, that claim's lead again.
// POST /api/tryon/claim (src/routes/public/tryon-claim.ts) checks the request and the limits first, and queues the lead and
// the message after.
//
// The claim comes before the render, since the look goes to WhatsApp only and the number is where it goes
// (docs/decisions/0104-the-try-ons-look-on-whatsapp-only.md). It opens no session: nothing on the site shows the look.
//
// A try-on lead does not make the person contactable: the gate's consent permits sending this result and no other message
// (docs/decisions/0012-zoho-sync.md). Growth may call them, as any lead (docs/decisions/0413-leads-for-growth.md).

import type { PresetId } from "../../config/presets.ts";
import type { JobState } from "../../config/tryon.ts";
import type { ConsentSource } from "../../policy/consents.ts";
import { recordConsent } from "../privacy/consents.ts";
import type { LeadAttribution } from "../leads/leads.ts";
import { recordEvent, type JobRow } from "./tryon.ts";
import { nameTyped, personByMobile } from "../clients/people.ts";
import { personOfNumber, personOfNumberSql } from "../../lib/second-numbers.ts";

/**
 * Reserves the job for this claim, so two claims at once cannot both create a lead; false when another claim
 * already has it.
 */
export async function reserveJob(db: D1Database, jobId: string, now: Date): Promise<boolean> {
  const reserved = await db
    .prepare("UPDATE tryon_jobs SET claimed_at = ?2 WHERE id = ?1 AND claimed_at IS NULL RETURNING id")
    .bind(jobId, now.toISOString())
    .first();
  return reserved !== null;
}

/**
 * The look this number had made, or being made, since `since`, and where it stands: a render asked for that did not fail;
 * null for none. A job claimed but never asked for has no look chosen and does not count, and the render's start checks
 * again (./start-look.ts), so several jobs claimed at once still make one look.
 */
export function lookSince(
  db: D1Database,
  mobileE164: string,
  since: Date,
): Promise<{ readonly state: JobState; readonly preset: PresetId } | null> {
  return db
    .prepare(
      `SELECT j.state, j.preset FROM tryon_jobs j
       WHERE j.person_id = ${personOfNumberSql("?1")} AND j.claimed_at >= ?2 AND j.preset IS NOT NULL
         AND j.state NOT IN ('awaiting_upload', 'failed')
       LIMIT 1`,
    )
    .bind(mobileE164, since.toISOString())
    .first<{ state: JobState; preset: PresetId }>();
}

interface NewClaim {
  readonly job: JobRow;
  readonly mobileE164: string;
  readonly name: string;
  /** Whether a person this makes is a test record (testRecordAtCreation, src/policy/staging-test-records.ts). */
  readonly testRecord: boolean;
  /** Where the claim, and so its two consents, was made. */
  readonly source: Extract<ConsentSource, "try_on" | "whatsapp_try_on">;
  /** The gate's notice it showed. */
  readonly gateNotice: string;
  readonly attribution: LeadAttribution;
  /** GA4's IDs for the visitor, for the look shared (docs/decisions/0362-tryon-look-shared.md); null for none. */
  readonly ga: { readonly clientId: string; readonly sessionId: string | null } | null;
  /** The browser the visitor cookie names, whose Decline counts unless the claim says it has since accepted. */
  readonly visitorId: string | null;
  /** Null where the request is not the visitor's own: WhatsApp's, for a photograph sent in our form there. */
  readonly ipHash: string | null;
  readonly requestId: string;
  readonly now: Date;
}

/** The person a claim is for, by the number it binds. */
const PERSON_BY_MOBILE = personOfNumberSql("?2");

/** The claim's lead, with how the visitor came to the try-on. */
function claimLead(
  db: D1Database,
  { claim, leadId, at }: { claim: NewClaim; leadId: string; at: string },
): D1PreparedStatement {
  const { attribution } = claim;
  return db
    .prepare(
      `INSERT INTO leads (id, person_id, created_at, source, utm_source, utm_medium, utm_campaign, utm_content,
         gclid, fbclid, referrer, landing_path, request_id)
       VALUES (?1, ${PERSON_BY_MOBILE}, ?3, 'tryon', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
    )
    .bind(
      leadId,
      claim.mobileE164,
      at,
      attribution.utm_source ?? null,
      attribution.utm_medium ?? null,
      attribution.utm_campaign ?? null,
      attribution.utm_content ?? null,
      attribution.gclid ?? null,
      attribution.fbclid ?? null,
      attribution.referrer ?? null,
      attribution.landing_path ?? null,
      claim.requestId,
    );
}

/**
 * Whether a claim is a decline, as SQL over its answer `?7` and its browser `?8`: the page says so, or the browser
 * declined already and the page does not say it has since accepted, as its touches are (../attribution/touches.ts).
 */
const CLAIM_DECLINED = `(?7 = 'denied' OR (?7 IS NOT 'granted'
  AND EXISTS (SELECT 1 FROM visitors WHERE id = ?8 AND declined_at IS NOT NULL)))`;

/**
 * Writes a reserved job's claim in one batch, and returns its lead. The look's message waits for the render, which
 * the claim comes before (src/queues/render.ts queues it once the look is stored). If the batch fails, the job's
 * reservation is let go.
 */
export async function recordClaim(db: D1Database, claim: NewClaim): Promise<string> {
  const { job, mobileE164, now } = claim;
  const leadId = crypto.randomUUID();
  const at = now.toISOString();

  try {
    await db.batch([
      // A returning person keeps their ID, whether they are contactable, and a name given with the number proved.
      personByMobile(db, {
        id: crypto.randomUUID(),
        mobile: mobileE164,
        name: claim.name,
        nameProved: true,
        testRecord: claim.testRecord,
        contactable: "as_before",
        at,
      }),
      nameTyped(db, { mobile: mobileE164, name: claim.name, proved: true }),
      recordConsent(db, {
        person: { mobileE164 },
        purpose: "result_delivery",
        granted: true,
        notice: claim.gateNotice,
        source: claim.source,
        rule: "always",
        ipHash: claim.ipHash,
        givenAt: at,
      }).statement,
      // The photo consent was given before the upload; it is recorded now that we know who gave it.
      recordConsent(db, {
        person: { mobileE164 },
        purpose: "tryon_photo",
        granted: true,
        notice: job.photo_consent_version,
        source: claim.source,
        rule: "always",
        ipHash: claim.ipHash === null ? null : job.ip_hash,
        givenAt: job.photo_consent_at,
      }).statement,
      claimLead(db, { claim, leadId, at }),
      // Every claim comes with its number proved by a code, so the try-on may show in its client's app. The
      // cookie bar's answer is kept here, with the claim, as the claim's touch is written after it and may fail; a
      // decline keeps no GA4 IDs.
      db
        .prepare(
          `UPDATE tryon_jobs SET person_id = ${personOfNumberSql("?1")}, lead_id = ?2,
             number_proved_at = ?3, ga_client_id = iif(${CLAIM_DECLINED}, NULL, ?4),
             ga_session_id = iif(${CLAIM_DECLINED}, NULL, ?5), gate_notice = ?6,
             ad_consent = iif(${CLAIM_DECLINED}, 'denied', ?7)
           WHERE id = ?9`,
        )
        .bind(
          mobileE164,
          leadId,
          at,
          claim.ga?.clientId ?? null,
          claim.ga?.sessionId ?? null,
          claim.gateNotice,
          claim.attribution.ad_consent ?? null,
          claim.visitorId,
          job.id,
        ),
      db
        .prepare(
          `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_id, state)
           VALUES (?1, ?3, ${PERSON_BY_MOBILE}, 'tryon_result', ?4, 'waiting')`,
        )
        .bind(crypto.randomUUID(), mobileE164, at, job.id),
      recordEvent({
        db,
        name: "tryon_claimed",
        subjectId: leadId,
        payload: { job_id: job.id, job_state: job.state },
        now,
      }),
    ]);
  } catch (error) {
    await db.prepare("UPDATE tryon_jobs SET claimed_at = NULL WHERE id = ?1").bind(job.id).run();
    throw error;
  }
  return leadId;
}

/**
 * The lead of a job already claimed, when its own number claims it again (the first answer may have been lost);
 * null for any other number, so a job ID alone never joins someone else's try-on.
 */
export async function leadOfOwnClaim(db: D1Database, job: JobRow, mobileE164: string): Promise<string | null> {
  const ownerId = await personOfNumber(db, mobileE164);
  return ownerId === null || ownerId !== job.person_id ? null : job.lead_id;
}
