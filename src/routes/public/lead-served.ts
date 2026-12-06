// POST /api/lead/served: /book's Book, pressed once the WhatsApp code has proved the number and the pincode is one we
// serve. The lead the first press kept (POST /api/lead) takes the pincode's city, and goes to the ads as their Lead
// (docs/decisions/0363-the-number-proved-and-the-area-first.md). It asks no Turnstile: the code was asked with one, and
// the proof is the check.

import { createRoute, z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { recordLeadConversion } from "../../domain/attribution/conversions.ts";
import { servedLead } from "../../domain/booking/public-lead.ts";
import { personWithMobile } from "../../domain/booking/form-person.ts";
import { mobileHashOf } from "../../domain/clients/number-codes.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { pincodeOf, takesNewClientsOn } from "../../domain/clients/service-area.ts";
import { PUBLIC_ORIGIN } from "../../config/environments.ts";
import { errorResponse } from "../../http/errors.ts";
import { answerKeyed, IdempotencyKeyHeaderSchema, onceForKey } from "../../http/idempotency.ts";
import { provedNumber } from "../../http/number-proof.ts";
import { usageKeyOf } from "../../http/usage-key.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { toE164 } from "../../lib/mobile.ts";
import { PincodeSchema } from "../schemas/service-area.ts";
import { PersonKeySchema } from "../schemas/usage.ts";

const LeadServedRequestSchema = z
  .object({
    mobile: z.string().max(20),
    number_code_id: z.uuid().openapi({
      description: "The WhatsApp code that proved the number (POST /api/number-code/verify) in the last 30 minutes.",
    }),
    pincode: PincodeSchema,
    event_id: z.uuid().openapi({
      description: "The ID the page's own Meta Pixel Lead carried, so Meta counts the browser's and the server's once.",
    }),
  })
  .strict();

const LeadServedSchema = z
  .object({
    counted: z.boolean().openapi({
      description:
        "Whether this Book was the lead's Lead for the ads, so the page sends its own with the same event_id. False for a lead counted already, for a client's number, where no lead was left in the last day, and for a number that stopped sharing with Google and Meta.",
    }),
    person_key: PersonKeySchema,
  })
  .strict()
  .openapi("LeadServed");

const leadServedRoute = createRoute({
  method: "post",
  path: "/api/lead/served",
  summary: "Book pressed: the lead's number proved, in a pincode we serve",
  request: {
    headers: IdempotencyKeyHeaderSchema,
    body: { required: true, content: { "application/json": { schema: LeadServedRequestSchema } } },
  },
  responses: {
    201: {
      description:
        "Taken, with the key the proved number is measured under. A client's proved number gets this answer too, not " +
        "counted: nothing is written of them but that key.",
      content: { "application/json": { schema: LeadServedSchema } },
    },
    400: errorResponse("invalid_request: fields names what was refused"),
    403: errorResponse("number_not_proved: no WhatsApp code that proved the number in the last 30 minutes"),
    429: errorResponse("rate_limited: this number has pressed Book too many times today"),
    409: errorResponse("idempotency_in_progress: the first request with this key is still running"),
    422: errorResponse(
      "not_bookable: the pincode takes no new clients; idempotency_key_reused: the key was used with a different body",
    ),
  },
});

export function registerLeadServed(app: App): void {
  app.openapi(leadServedRoute, async (c) => {
    const body = c.req.valid("json");
    const keyed = { route: "POST /api/lead/served", key: c.req.valid("header")["idempotency-key"], request: body };
    const run = await onceForKey(c, keyed, async () => {
      const mobileE164 = toE164(body.mobile);
      if (mobileE164 === null) return { ok: false as const, code: "invalid_request" as const, fields: ["mobile"] };
      if (!(await provedNumber(c, body.number_code_id, mobileE164))) {
        return { ok: false as const, code: "number_not_proved" as const };
      }
      const db = c.env.DB;
      const now = c.var.deps.now();
      const { settings } = c.var.config;
      const mobileHash = await mobileHashOf(settings.ipHashSalt, mobileE164);
      if (!(await takeOne(db, "lead_served:mobile", mobileHash, { now, settings }))) {
        return { ok: false as const, code: "rate_limited" as const };
      }
      const pincode = await pincodeOf(db, body.pincode);
      if (pincode === null || !takesNewClientsOn(pincode, indiaDate(now))) {
        return { ok: false as const, code: "not_bookable" as const };
      }
      const personId = await personWithMobile(db, mobileE164);
      const leadId = personId === null ? null : await servedLead(db, { personId, pincode, now });
      const counted =
        personId !== null &&
        leadId !== null &&
        (await recordLeadConversion(db, {
          eventId: body.event_id,
          leadId,
          personId,
          sourceUrl: `${PUBLIC_ORIGIN[c.var.config.environment]}/book`,
          now,
        }));
      const personKey = personId === null ? null : await usageKeyOf(c, personId);
      return { ok: true as const, body: { counted, person_key: personKey } };
    });
    return answerKeyed(c, run);
  });
}
