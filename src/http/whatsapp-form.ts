// What our forms inside WhatsApp need of a request. The booking form (src/domain/whatsapp/booking-form.ts): the site's form
// request, for the number the form was sent to, which WhatsApp itself proved. The try-on form
// (src/domain/whatsapp/look-form.ts): the try-on, for the same number. The questions before a visit
// (src/domain/whatsapp/questions-form.ts): the hair profile of the client whose number it is. The request comes from WhatsApp's servers, so its
// address and browser say nothing of the client.

import type { Context } from "hono";
import { WHATSAPP_FORMS_PATH } from "../config/whatsapp-forms.ts";
import { hairQuestionsFor, recordFromClient } from "../domain/clients/hair-profiles.ts";
import { mobileHashOf } from "../domain/clients/number-codes.ts";
import { takeOne } from "../domain/sign-in/rate-limit.ts";
import { makeWhatsappLook, whyNoLook } from "../domain/try-on/whatsapp-look.ts";
import type { BookingFormContext } from "../domain/whatsapp/booking-form.ts";
import type { OncePerPress, PressOutcome } from "../domain/whatsapp/form-answer.ts";
import type { FormHolder } from "../domain/whatsapp/form-token.ts";
import type { LookFormContext } from "../domain/whatsapp/look-form.ts";
import { sayInChat } from "../domain/whatsapp/menu.ts";
import type { QuestionsFormContext } from "../domain/whatsapp/questions-form.ts";
import type { FormRequest } from "../domain/booking/public-booking.ts";
import { sha256Hex } from "../lib/hash.ts";
import { takesPaymentsOnline } from "../providers/payments/index.ts";
import { suggestBuildings } from "./address-save.ts";
import { afterResponse } from "./after-response.ts";
import type { AppEnv } from "./context.ts";
import { onceForKey } from "./idempotency.ts";
import { inboundContext } from "./inbound-context.ts";
import { opsInputs } from "./ops-inputs.ts";
import { formRequest } from "./public-form.ts";
import { personOfNumberSql } from "../lib/second-numbers.ts";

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

/** Runs a press's work once: the same press, of the same form, is answered as it was. */
const oncePerPress =
  <Outcome extends PressOutcome>(c: Context<AppEnv>, token: string): OncePerPress<Outcome> =>
  async (asked, work) => {
    const key = await sha256Hex(`${token} ${JSON.stringify(asked)}`);
    const run = await onceForKey(c, { route: `POST ${WHATSAPP_FORMS_PATH}`, key, request: asked }, work);
    if (run.kind === "ran") return { outcome: run.outcome, again: false };
    return run.kind === "replay" ? { outcome: { ok: true, body: run.body } as Outcome, again: true } : null;
  };

export function bookingFormContext(c: Context<AppEnv>, holder: FormHolder, token: string): BookingFormContext {
  const { deps, config } = c.var;
  return {
    form: whatsappRequest(c, holder.mobileE164),
    holder,
    token,
    alertOnce: deps.alertOnce,
    paysInApp: config.settings.payBeforeFit && takesPaymentsOnline(deps.payments),
    once: oncePerPress(c, token),
    say: (text) => sayInChat(inboundContext(c), holder.mobileE164, text),
    findBuildings: async (typed, pincode, session) => {
      const asker = await mobileHashOf(config.settings.ipHashSalt, holder.mobileE164);
      const limitScope = "whatsapp_address_suggest";
      const found = await suggestBuildings(c, { limitScope, asker, q: typed, session, pincode });
      return found.ok ? found.suggestions : null;
    },
  };
}

export async function lookFormContext(c: Context<AppEnv>, holder: FormHolder, token: string): Promise<LookFormContext> {
  const { deps, config, log, requestId } = c.var;
  const { mobileE164, language } = holder;
  const { environment, settings } = config;
  const lookDays = (await opsInputs(c)).tryonLookDays;
  const at = { now: deps.now(), settings, lookDays };
  return {
    holder,
    once: oncePerPress(c, token),
    lookDays,
    whyNoLook: () => whyNoLook({ ...at, db: c.env.DB }, mobileE164),
    makeLook: (look) =>
      makeWhatsappLook(
        {
          ...at,
          env: c.env,
          environment,
          photos: deps.formPhotos,
          alert: deps.alert,
          alertOnce: deps.alertOnce,
          resolveAlert: deps.resolveAlert,
          log,
          requestId,
          later: (work) => afterResponse(c, work),
        },
        { ...look, mobileE164, language },
      ),
  };
}

export async function questionsFormContext(c: Context<AppEnv>, holder: FormHolder): Promise<QuestionsFormContext> {
  const db = c.env.DB;
  const now = c.var.deps.now();
  const client = await db
    .prepare(`SELECT id FROM people WHERE id = ${personOfNumberSql("?1")}`)
    .bind(holder.mobileE164)
    .first<{ id: string }>();
  return {
    holder,
    now,
    left: () => (client === null ? Promise.resolve(null) : hairQuestionsFor(db, client.id)),
    record: (answers) => (client === null ? Promise.resolve() : recordFromClient(db, client.id, answers, now)),
  };
}
