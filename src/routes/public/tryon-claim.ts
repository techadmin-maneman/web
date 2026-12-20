// POST /api/tryon/claim: the gate that asks where to send the look.
//
// The look goes to WhatsApp only, and never to the site
// (docs/decisions/0104-the-try-ons-look-on-whatsapp-only.md), so the gate comes
// before the render: the claim is accepted once the photograph is uploaded and
// a WhatsApp code has proved the number (src/routes/public/number-codes.ts), and
// POST /api/tryon/generate refuses a job no claim has. A claim whose look
// could not be sent is refused before anything is written. What a claim writes
// is src/domain/try-on/tryon-claims.ts.

import { whatsAppBridgeDown } from "../../domain/platform/alerts.ts";
import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { App, AppEnv } from "../../http/context.ts";
import { CURRENT_NOTICE } from "../../config/notices.ts";
import { TRYON_STAGES } from "../../config/tryon.ts";
import { isSpent, takeOne } from "../../domain/sign-in/rate-limit.ts";
import { isTestNumber } from "../../domain/platform/test-records.ts";
import { testRecordAtCreation } from "../../policy/staging-test-records.ts";
import { keepNumberProved } from "../../domain/clients/number-checked.ts";
import { loadJob, type JobRow } from "../../domain/try-on/tryon.ts";
import { leadOfOwnClaim, lookSince, recordClaim, reserveJob } from "../../domain/try-on/tryon-claims.ts";
import { errorResponse } from "../../http/errors.ts";
import { answerKeyed, IdempotencyKeyHeaderSchema, onceForKey } from "../../http/idempotency.ts";
import { provedNumber } from "../../http/number-proof.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { PersonNameSchema } from "../../http/openapi.ts";
import { visitorOf } from "../../http/visitor.ts";
import { visitContextOf } from "../../http/visit-context.ts";
import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import { recordLeadConversion } from "../../domain/attribution/conversions.ts";
import { touchForLead } from "../../domain/attribution/lead-touch.ts";
import { personWithMobile } from "../../domain/booking/form-person.ts";
import { mobileHashOf } from "../../domain/clients/number-codes.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { INDIAN_MOBILE_PATTERN, toE164 } from "../../lib/mobile.ts";
import { undelivered } from "../../policy/tryon-delivery.ts";
import { enqueue } from "../../domain/platform/enqueue.ts";
import { messageHeldBack } from "../../queues/messaging.ts";
import { NumberCodeIdSchema } from "../schemas/number-code.ts";
import { AttributionSchema } from "../schemas/attribution.ts";
import { PersonKeySchema } from "../schemas/usage.ts";
import { usageKeyOf } from "../../http/usage-key.ts";

const ClaimRequestSchema = z
  .object({
    job_id: z.uuid(),
    name: PersonNameSchema,
    mobile: z.string().regex(INDIAN_MOBILE_PATTERN).openapi({ example: "98100 00000" }),
    number_code_id: NumberCodeIdSchema,
    stage: z.enum(TRYON_STAGES).optional().openapi({
      description:
        "Ignored: the try-on no longer asks where the hair loss is. Taken from the site of the release before.",
    }),
    notice_version: z
      .string()
      .min(1)
      .max(40)
      .optional()
      .openapi({
        example: "gate-v6",
        description:
          "The gate's notice the page showed: the current one, the only one a claim may record, when left out " +
          "(docs/decisions/0104-the-try-ons-look-on-whatsapp-only.md).",
      }),
    attribution: AttributionSchema,
    ga_client_id: z
      .string()
      .regex(/^\d{1,12}\.\d{9,11}$/)
      .optional()
      .openapi({
        example: "1234567890.1764750000",
        description:
          "GA4's ID for this browser, from its _ga cookie, so GA4 is told of the look shared under the visitor who " +
          "made it (docs/decisions/0362-tryon-look-shared.md). Left out where the visitor declined the cookie bar.",
      }),
    ga_session_id: z
      .string()
      .regex(/^\d{9,11}$/)
      .optional()
      .openapi({ example: "1764750000", description: "GA4's ID for this visit's session, from its stream's cookie." }),
  })
  .strict()
  .openapi("ClaimRequest");

const ClaimResponseSchema = z
  .object({ lead_id: z.uuid(), person_key: PersonKeySchema })
  .strict()
  .openapi("ClaimResponse", { description: "Saved: the look goes to this number on WhatsApp once it is made." });
type ClaimResponse = z.infer<typeof ClaimResponseSchema>;

const claimRoute = createRoute({
  method: "post",
  path: "/api/tryon/claim",
  summary: "The gate: where to send the look on WhatsApp, given before the look is made",
  request: {
    headers: IdempotencyKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: ClaimRequestSchema } } },
  },
  responses: {
    201: { description: "Saved", content: { "application/json": { schema: ClaimResponseSchema } } },
    400: errorResponse("invalid_request: see error.fields"),
    404: errorResponse("not_found"),
    403: errorResponse(
      "look_limit_reached: this number had its look in the last thirty days; number_not_proved: no WhatsApp code " +
        "proved the number in the last 30 minutes",
    ),
    409: errorResponse(
      "job_not_claimable: no photo was uploaded, its render was asked for already, or it is another number's; " +
        "idempotency_in_progress",
    ),
    422: errorResponse("idempotency_key_reused"),
    429: errorResponse("rate_limited: this number has had its claims, or its looks, for today"),
    503: errorResponse("whatsapp_unavailable: WhatsApp cannot send the look, so the try-on does not run"),
  },
});

const IDEMPOTENCY_ROUTE = "POST /api/tryon/claim";

type Outcome =
  | { readonly ok: true; readonly body: ClaimResponse }
  | {
      readonly ok: false;
      readonly code:
        | "invalid_request"
        | "number_not_proved"
        | "not_found"
        | "job_not_claimable"
        | "look_limit_reached"
        | "rate_limited"
        | "whatsapp_unavailable";
      readonly fields?: string[];
    };

export function registerTryonClaim(app: App): void {
  app.openapi(claimRoute, async (c) => {
    const request = c.req.valid("json");
    const key = c.req.valid("header")["idempotency-key"];

    const run = await onceForKey(c, { route: IDEMPOTENCY_ROUTE, key, request }, () => claim(c, request));
    return answerKeyed(c, run);
  });
}

/** A job the gate may claim: its photograph is uploaded, and its render is not yet asked for. */
function claimable(job: JobRow): boolean {
  return job.state === "awaiting_upload" && job.uploaded_at !== null;
}

async function claim(c: Context<AppEnv>, request: z.infer<typeof ClaimRequestSchema>): Promise<Outcome> {
  const { settings } = c.var.config;
  const { deps, log, requestId } = c.var;
  const db = c.env.DB;
  const now = deps.now();

  const mobileE164 = toE164(request.mobile);
  if (mobileE164 === null) return { ok: false, code: "invalid_request", fields: ["mobile"] };
  const gateNotice = request.notice_version ?? CURRENT_NOTICE.result_delivery;
  if (gateNotice !== CURRENT_NOTICE.result_delivery) {
    return { ok: false, code: "invalid_request", fields: ["notice_version"] };
  }
  if (!(await provedNumber(c, request.number_code_id, mobileE164))) {
    return { ok: false, code: "number_not_proved" };
  }
  // Whatever the claim comes to, the gate's code proved the number of whoever holds it.
  await keepNumberProved(db, { mobile: mobileE164, now, log });

  const job = await loadJob(db, request.job_id);
  if (job === null) return { ok: false, code: "not_found" };
  if (job.lead_id !== null) return claimAgain(c, job, mobileE164);
  if (!claimable(job)) return { ok: false, code: "job_not_claimable" };
  const { tryonLookDays } = await opsInputs(c);
  if ((await lookSince(db, mobileE164, new Date(now.getTime() - tryonLookDays * DAY_MS))) !== null) {
    return { ok: false, code: "look_limit_reached" };
  }

  const why = undelivered({
    messaging: settings.messaging,
    bridgeDown: await whatsAppBridgeDown(db),
    heldBack: messageHeldBack(settings.messaging, {
      mobile_e164: mobileE164,
      test_record: (await isTestNumber(db, c.var.config.environment, mobileE164, request.name)) ? 1 : 0,
      kind: "tryon_result",
    }),
    capSpent: await isSpent(db, "message:result:mobile", await mobileHashOf(settings.ipHashSalt, mobileE164), {
      now,
      settings,
    }),
  });
  if (why === "number_capped") return { ok: false, code: "rate_limited" };
  if (why !== null) {
    log.info("tryon_claim_undelivered", { job_id: job.id, why });
    return { ok: false, code: "whatsapp_unavailable" };
  }

  const withinLimit = await takeOne(db, "tryon:claim:mobile", await mobileHashOf(settings.ipHashSalt, mobileE164), {
    now,
    settings,
  });
  if (!withinLimit) return { ok: false, code: "rate_limited" };

  if (!(await reserveJob(db, job.id, now))) return { ok: false, code: "job_not_claimable" };
  const visitor = await visitorOf(c);
  const visit = visitContextOf(c);
  const leadId = await recordClaim(db, {
    job,
    mobileE164,
    name: request.name,
    testRecord: testRecordAtCreation(c.var.config.environment, request.name),
    source: "try_on",
    gateNotice,
    attribution: request.attribution ?? {},
    // GA4's IDs are kept only for a visitor who did not decline the cookie bar.
    ga:
      request.ga_client_id === undefined || request.attribution?.ad_consent === "denied"
        ? null
        : { clientId: request.ga_client_id, sessionId: request.ga_session_id ?? null },
    visitorId: visit.visitorId,
    ipHash: visitor.ipHash,
    requestId,
    now,
  });
  log.info("tryon_claimed", { lead_id: leadId, job_id: job.id });
  const personId = await personWithMobile(db, mobileE164);
  if (personId !== null) {
    await recordTryonAttribution(
      { db, environment: c.var.config.environment, log },
      { leadId, personId, visit, attribution: request.attribution ?? {}, now },
    );
  }

  await enqueue(c.env.CRM_QUEUE, { lead_id: leadId, request_id: requestId }, { log, ifLost: "sweeper" });
  const personKey = personId === null ? null : await usageKeyOf(c, personId);
  return { ok: true, body: { lead_id: leadId, person_key: personKey } };
}

async function recordTryonAttribution(
  env: {
    readonly db: D1Database;
    readonly environment: keyof typeof PUBLIC_ORIGIN;
    readonly log: Parameters<typeof touchForLead>[2];
  },
  input: Parameters<typeof touchForLead>[1] & { readonly leadId: string },
): Promise<void> {
  await touchForLead(env.db, input, env.log);
  await recordLeadConversion(env.db, {
    eventId: crypto.randomUUID(),
    leadId: input.leadId,
    personId: input.personId,
    sourceUrl: `${PUBLIC_ORIGIN[env.environment]}/try`,
    now: input.now,
  });
}

/** A job already claimed, claimed again: its lead for its own number, refused for any other. */
async function claimAgain(c: Context<AppEnv>, job: JobRow, mobileE164: string): Promise<Outcome> {
  const leadId = await leadOfOwnClaim(c.env.DB, job, mobileE164);
  if (leadId === null) return { ok: false, code: "job_not_claimable" };
  const personId = await personWithMobile(c.env.DB, mobileE164);
  return { ok: true, body: { lead_id: leadId, person_key: personId === null ? null : await usageKeyOf(c, personId) } };
}
