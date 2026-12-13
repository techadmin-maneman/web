// POST /api/lead/pincode: each pincode given on /book or a city page's hero, once the WhatsApp code has proved the
// number, kept with the lead they left (docs/decisions/0391-cohorts-before-a-booking.md). It tells Growth how far
// someone got who then stops. The page sends it and waits for nothing: no step of theirs rests on it.

import { createRoute, z } from "@hono/zod-openapi";
import { personWithMobile } from "../../domain/booking/form-person.ts";
import { leadPincode } from "../../domain/booking/public-lead.ts";
import { mobileHashOf } from "../../domain/clients/number-codes.ts";
import { takesNewClients } from "../../domain/clients/service-area.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { provedNumber } from "../../http/number-proof.ts";
import { toE164 } from "../../lib/mobile.ts";
import { NumberCodeIdSchema } from "../schemas/number-code.ts";
import { PincodeSchema } from "../schemas/service-area.ts";

const leadPincodeRoute = createRoute({
  method: "post",
  path: "/api/lead/pincode",
  summary: "Keep the pincode given at a booking's first step with the lead left there",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({ mobile: z.string().max(20), number_code_id: NumberCodeIdSchema, pincode: PincodeSchema })
          .strict()
          .openapi("LeadPincodeRequest"),
      ),
    },
  },
  responses: {
    204: {
      description: "Taken. A client's number, or one that left no lead, gets this answer too: nothing is written",
    },
    400: errorResponse("invalid_request: fields names what was refused"),
    403: errorResponse("number_not_proved: no WhatsApp code that proved the number in the last 30 minutes"),
    429: errorResponse("rate_limited: this number has given too many pincodes today"),
  },
});

export function registerLeadPincode(app: App): void {
  app.openapi(leadPincodeRoute, async (c) => {
    const { mobile, number_code_id: codeId, pincode } = c.req.valid("json");
    const mobileE164 = toE164(mobile);
    if (mobileE164 === null) return refuse(c, "invalid_request", ["mobile"]);
    if (!(await provedNumber(c, codeId, mobileE164))) return refuse(c, "number_not_proved");
    const db = c.env.DB;
    const now = c.var.deps.now();
    const { settings } = c.var.config;
    const mobileHash = await mobileHashOf(settings.ipHashSalt, mobileE164);
    if (!(await takeOne(db, "lead_pincode:mobile", mobileHash, { now, settings }))) return refuse(c, "rate_limited");
    const personId = await personWithMobile(db, mobileE164);
    if (personId !== null) {
      await leadPincode(db, { personId, pincode, served: await takesNewClients(db, pincode, now), now });
    }
    return c.body(null, 204);
  });
}
