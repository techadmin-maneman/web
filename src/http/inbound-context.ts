// What a provider's hook gives the inbound port (src/domain/messages/inbound.ts): the request's database, clock and
// ways to answer.

import type { Context } from "hono";
import { copyPhoto } from "../domain/care/chat-photos.ts";
import { leadWhoseTasksItClears } from "../domain/leads/lead-steps.ts";
import { leadStopStatements } from "../domain/leads/stopped.ts";
import type { InboundContext } from "../domain/messages/inbound.ts";
import { whyNoLook } from "../domain/try-on/whatsapp-look.ts";
import { formToken, type FormHolder } from "../domain/whatsapp/form-token.ts";
import { questionsFormFor } from "../domain/whatsapp/questions-in-chat.ts";
import { toE164 } from "../lib/mobile.ts";
import { afterResponse } from "./after-response.ts";
import type { AppEnv } from "./context.ts";
import { opsInputs } from "./ops-inputs.ts";
import { queueMessage } from "./queue-message.ts";
import { tasksBefore } from "./task-board.ts";

/** The secret a provider's hook sends as "Authorization: Bearer <token>", kept out of every URL a proxy logs. */
export const bearerToken = (c: Context<AppEnv>): string =>
  c.req.header("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";

/** Our forms take an Indian number alone, as the site's do. */
const isIndian = (mobileE164: string): boolean => toE164(mobileE164) !== null;

/** A form to send: its ID, and a token that says whose it is. */
const sentForm = async (c: Context<AppEnv>, id: string, holder: FormHolder) => ({
  id,
  token: await formToken(c.var.config.settings.tryon.linkSigningKey, holder, c.var.deps.now()),
});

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
      const id = settings.messaging.msg91?.forms?.booking?.[language];
      if (id === undefined || !settings.selfServeConsultations || !isIndian(mobileE164)) return null;
      return sentForm(c, id, { form: "book", mobileE164, language });
    },
    lookForm: async (mobileE164, language) => {
      const { settings } = c.var.config;
      const id = settings.messaging.msg91?.forms?.look?.[language];
      if (id === undefined || !isIndian(mobileE164)) return null;
      const days = (await opsInputs(c)).tryonLookDays;
      const why = await whyNoLook({ db: c.env.DB, settings, now: c.var.deps.now(), lookDays: days }, mobileE164);
      if (why === "unavailable") return null;
      return why === null ? sentForm(c, id, { form: "look", mobileE164, language }) : { noLook: why, days };
    },
    questionsForm: (mobileE164, language) =>
      questionsFormFor(c.var.config.settings, { mobileE164, language }, c.var.deps.now()),
    queue: (messageId) => queueMessage(c, messageId),
    alsoStops: (personId) => leadStopStatements(c.env.DB, { personId, now: c.var.deps.now() }),
    // What their message clears is by System: they wrote, and nobody did anything.
    clearing: async (mobileE164, how) =>
      tasksBefore(c, {
        person: await leadWhoseTasksItClears(c.env.DB, mobileE164, how === "wrote_back" ? "words" : "stop"),
        how,
        by: null,
      }),
    copyPhoto: (photoId) =>
      afterResponse(
        c,
        copyPhoto({ db: c.env.DB, bucket: c.env.CLIENT_PHOTOS }, c.var.deps, photoId, c.var.deps.now()).catch(
          (error: unknown) => {
            c.var.log.warn("chat_photo_not_copied", { photo_id: photoId, error });
          },
        ),
      ),
    log: c.var.log,
  };
}
