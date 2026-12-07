// What the booking form inside WhatsApp needs of a request (src/domain/whatsapp/booking-form.ts): the site's form
// request, for the number the form was sent to, which WhatsApp itself proved. The request comes from WhatsApp's servers,
// so its address and browser say nothing of the client.

import type { Context } from "hono";
import { WHATSAPP_FORMS_PATH } from "../config/whatsapp-forms.ts";
import { mobileHashOf } from "../domain/clients/number-codes.ts";
import { takeOne } from "../domain/sign-in/rate-limit.ts";
import type { BookingFormContext } from "../domain/whatsapp/booking-form.ts";
import type { FormHolder } from "../domain/whatsapp/booking-form-token.ts";
import { sayInChat } from "../domain/whatsapp/menu.ts";
import type { FormRequest } from "../domain/booking/public-booking.ts";
import { sha256Hex } from "../lib/hash.ts";
import { takesPaymentsOnline } from "../providers/payments/index.ts";
import type { AppEnv } from "./context.ts";
import { onceForKey } from "./idempotency.ts";
import { inboundContext } from "./inbound-context.ts";
import { formRequest } from "./public-form.ts";

function whatsappRequest(c: Context<AppEnv>, mobileE164: string): FormRequest {
  const { settings } = c.var.config;
  return {
    ...formRequest(c),
    checkPerson: async () => {
      const key = await mobileHashOf(settings.ipHashSalt, mobileE164);
      const within = await takeOne(c.env.DB, "booking:mobile", key, { now: c.var.deps.now(), settings });
      return within ? { ok: true, mobile: mobileE164, ipHash: null } : { ok: false, code: "rate_limited" };
    },
    provedNumber: () => Promise.resolve(true),
    visit: { visitorId: null, userAgent: null, clientIp: null },
    via: "whatsapp",
  };
}

export function bookingFormContext(c: Context<AppEnv>, holder: FormHolder, token: string): BookingFormContext {
  const { deps, config } = c.var;
  return {
    form: whatsappRequest(c, holder.mobileE164),
    holder,
    token,
    alertOnce: deps.alertOnce,
    paysInApp: config.settings.payBeforeFit && takesPaymentsOnline(deps.payments),
    once: async (asked, work) => {
      const key = await sha256Hex(`${token} ${JSON.stringify(asked)}`);
      const run = await onceForKey(c, { route: `POST ${WHATSAPP_FORMS_PATH}`, key, request: asked }, work);
      if (run.kind === "ran") return { outcome: run.outcome, again: false };
      return run.kind === "replay" ? { outcome: { ok: true, body: run.body }, again: true } : null;
    },
    say: (text) => sayInChat(inboundContext(c), holder.mobileE164, text),
  };
}
