// What a provider's hook gives the inbound port (src/domain/messages/inbound.ts): the request's database, clock and
// ways to answer.

import type { Context } from "hono";
import type { InboundContext } from "../domain/messages/inbound.ts";
import { bookingFormToken } from "../domain/whatsapp/booking-form-token.ts";
import { toE164 } from "../lib/mobile.ts";
import type { AppEnv } from "./context.ts";
import { opsInputs } from "./ops-inputs.ts";
import { queueMessage } from "./queue-message.ts";

/** The secret a provider's hook sends as "Authorization: Bearer <token>", kept out of every URL a proxy logs. */
export const bearerToken = (c: Context<AppEnv>): string =>
  c.req.header("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";

export function inboundContext(c: Context<AppEnv>): InboundContext {
  return {
    db: c.env.DB,
    now: c.var.deps.now(),
    requestId: c.var.requestId,
    messaging: c.var.deps.messaging,
    messagingSettings: c.var.config.settings.messaging,
    environment: c.var.config.environment,
    careHours: async () => (await opsInputs(c)).careHours,
    menuOn: async () => (await opsInputs(c)).whatsappMenu === "on",
    bookingForm: async (mobileE164, language) => {
      const { settings } = c.var.config;
      const form = settings.messaging.msg91?.forms?.booking?.[language];
      // A visit is booked for an Indian number, as on the site.
      if (form === undefined || !settings.selfServeConsultations || toE164(mobileE164) === null) return null;
      const holder = { mobileE164, language };
      return { id: form, token: await bookingFormToken(settings.tryon.linkSigningKey, holder, c.var.deps.now()) };
    },
    queue: (messageId) => queueMessage(c, messageId),
    log: c.var.log,
  };
}
