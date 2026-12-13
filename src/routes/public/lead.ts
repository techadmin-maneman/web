// POST /api/lead: the name and number /book asks for first, or a city page's hero (ADR 0364), kept as a lead before the
// visit is chosen (docs/decisions/0116-book-asks-for-the-name-and-number-first.md). Checked as a booking is, with
// Turnstile and the day's limits per number and address, which the booking that follows shares.

import { createRoute, z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { recordLeadConversion } from "../../domain/attribution/conversions.ts";
import { AD_NOTICE } from "../../config/notices.ts";
import { leadNumberProved, leaveNameAndNumber } from "../../domain/booking/public-lead.ts";
import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import { errorResponse } from "../../http/errors.ts";
import { answerKeyed, IdempotencyKeyHeaderSchema, onceForKey } from "../../http/idempotency.ts";
import { PersonNameSchema } from "../../http/openapi.ts";
import { provedLately } from "../../http/number-proof.ts";
import { formRequest } from "../../http/public-form.ts";
import { AttributionSchema } from "../schemas/attribution.ts";
import { LandingLineSchema, TermsSchema } from "../schemas/terms.ts";

const LeadRequestSchema = z
  .object({
    name: PersonNameSchema,
    mobile: z.string().max(20),
    consent: z.literal(true).openapi({ description: '"You may contact me on WhatsApp about this consultation."' }),
    terms: TermsSchema,
    turnstile_token: z.string().min(1).max(2048),
    attribution: AttributionSchema,
    notice: LandingLineSchema,
    ad_notice: z.string().max(40).optional().openapi({
      description: "The version of the line under the button that says the details are shared with Google and Meta.",
    }),
    event_id: z.uuid().optional().openapi({
      description:
        "The ID the page's own Meta Pixel event carried, so Meta counts the browser's and the server's once.",
    }),
  })
  .strict()
  // A city page's hero shows its one line and no ad line: a lead names the line it was shown, not both.
  .refine((body) => body.notice === undefined || body.ad_notice === undefined, {
    message: "name the hero's line or the ad line, not both",
    path: ["notice"],
  });

const LeadLeftSchema = z.object({}).strict().openapi("LeadLeft");

const leadRoute = createRoute({
  method: "post",
  path: "/api/lead",
  summary: "Leave a name and number before choosing the visit",
  request: {
    headers: IdempotencyKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: LeadRequestSchema } } },
  },
  responses: {
    201: {
      description: "Kept. Every number gets this answer, a client's too, for whom nothing is written.",
      content: { "application/json": { schema: LeadLeftSchema } },
    },
    400: errorResponse("invalid_request: fields names what was refused"),
    403: errorResponse("turnstile_failed"),
    409: errorResponse("idempotency_in_progress: the first request with this key is still running"),
    422: errorResponse("idempotency_key_reused: the key was used with a different body"),
    429: errorResponse("rate_limited"),
    503: errorResponse("unavailable: Turnstile could not be reached"),
  },
});

export function registerLead(app: App): void {
  app.openapi(leadRoute, async (c) => {
    const body = c.req.valid("json");
    const keyed = { route: "POST /api/lead", key: c.req.valid("header")["idempotency-key"], request: body };
    const run = await onceForKey(c, keyed, async () => {
      const left = await leaveNameAndNumber(formRequest(c), {
        name: body.name,
        mobile: body.mobile,
        turnstileToken: body.turnstile_token,
        attribution: body.attribution ?? {},
        adNotice: body.ad_notice === AD_NOTICE.version ? body.ad_notice : null,
        notice: body.notice ?? null,
      });
      if (!left.ok) return left;
      // A number proved already, as on /try, is asked no code here, so its lead is marked now (ADR 0391).
      if (left.lead !== null && (await provedLately(c, body.mobile))) {
        await leadNumberProved(c.env.DB, { personId: left.lead.personId, now: c.var.deps.now() });
      }
      if (left.lead !== null && body.event_id !== undefined) {
        await recordLeadConversion(c.env.DB, {
          eventId: body.event_id,
          ...left.lead,
          sourceUrl: `${PUBLIC_ORIGIN[c.var.config.environment]}/book`,
          now: c.var.deps.now(),
        });
      }
      return { ok: true as const, body: {} };
    });
    return answerKeyed(c, run);
  });
}
