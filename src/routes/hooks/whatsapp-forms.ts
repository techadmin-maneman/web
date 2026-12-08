// POST /api/hooks/whatsapp-forms: what is pressed in our forms inside WhatsApp, as Meta's docs give it ("Implementing
// endpoints for Flows"; docs/decisions/0376-booking-inside-whatsapp.md). WhatsApp signs each request with our Meta app's
// secret and locks it with our public key (src/lib/form-envelope.ts); the answer, the form's next screen, goes back
// locked, within ten seconds. The statuses are Meta's: 432 for a signature that does not match, 421 for a request our
// key does not open, which has WhatsApp fetch the key again, and 427 for a form that is over.
//
// The form says who is pressing by the token it was sent with, never by anything typed.

import { createRoute, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { FORM_EXPIRED, WHATSAPP_FORMS_PATH } from "../../config/whatsapp-forms.ts";
import { webhookRefused, webhookTaken } from "../../domain/platform/hook-alerts.ts";
import { answerBookingForm, bookingFormOpens } from "../../domain/whatsapp/booking-form.ts";
import type { FormAnswer } from "../../domain/whatsapp/form-answer.ts";
import { holderOf, type FormHolder } from "../../domain/whatsapp/form-token.ts";
import { answerLookForm, lookFormOpens } from "../../domain/whatsapp/look-form.ts";
import { answerQuestionsForm, questionsFormOpens } from "../../domain/whatsapp/questions-form.ts";
import { cappedBody } from "../../lib/capped-body.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { bookingFormContext, lookFormContext, questionsFormContext } from "../../http/whatsapp-form.ts";
import { formKey, openForm, type OpenedForm } from "../../lib/form-envelope.ts";
import { saltedHash, secretsMatch } from "../../lib/hash.ts";

const formsHookRoute = createRoute({
  method: "post",
  path: WHATSAPP_FORMS_PATH,
  summary: "Our forms inside WhatsApp: each press, signed and locked by WhatsApp, answered with the form's next screen",
  responses: {
    200: { description: "The next screen, locked, as base64 text" },
    404: errorResponse("not_found: the forms are not switched on (no META_APP_SECRET or WHATSAPP_FORM_PRIVATE_KEY)"),
    421: { description: "Our key does not open the request" },
    427: { description: "The form is over; its words, locked, as base64 text" },
    432: { description: "The signature does not match" },
  },
});

/** The longest request read: what is filled in is a few lines. */
const MAX_BODY_BYTES = 64 * 1024;

const Envelope = z.object({
  encrypted_flow_data: z.string(),
  encrypted_aes_key: z.string(),
  initial_vector: z.string(),
});

const Pressed = z.looseObject({
  action: z.string(),
  flow_token: z.string().max(400).default(""),
  data: z.looseObject({ error: z.string().optional() }).optional(),
});

const bare = (status: number): Response => new Response(null, { status });

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
};

/** The request opened with our key; null where it does not open, or the key itself cannot be read. */
async function opened(c: Context<AppEnv>, privateKey: string, body: string): Promise<OpenedForm | null> {
  const envelope = Envelope.safeParse(jsonOf(body));
  if (!envelope.success) return null;
  const key = await formKey(privateKey).catch(() => null);
  if (key === null) c.var.log.error("whatsapp_form_key_unreadable");
  return key === null ? null : openForm(key, envelope.data);
}

/** A form as it opens. */
async function opening(c: Context<AppEnv>, holder: FormHolder): Promise<FormAnswer> {
  switch (holder.form) {
    case "book":
      return bookingFormOpens("");
    case "look":
      return lookFormOpens("");
    case "questions":
      return questionsFormOpens(await (await questionsFormContext(c, holder)).left());
  }
}

/** What a press in a form is answered with; null for one that cannot be read. */
async function answerToPress(
  c: Context<AppEnv>,
  holder: FormHolder,
  token: string,
  data: unknown,
): Promise<FormAnswer | null> {
  switch (holder.form) {
    case "book":
      return answerBookingForm(bookingFormContext(c, holder, token), data);
    case "look":
      return answerLookForm(await lookFormContext(c, holder, token), data);
    case "questions":
      return answerQuestionsForm(await questionsFormContext(c, holder), data);
  }
}

/** What a request opened is answered with, and its status. */
async function answerTo(
  c: Context<AppEnv>,
  body: unknown,
): Promise<{ readonly status: number; readonly answer: object }> {
  const { config, deps, log } = c.var;
  const pressed = Pressed.safeParse(body).data;
  if (pressed?.action === "ping") return { status: 200, answer: { data: { status: "active" } } };
  if (pressed?.data?.error !== undefined) {
    log.warn("whatsapp_form_answer_refused", { error: pressed.data.error.slice(0, 60) });
    return { status: 200, answer: { data: { acknowledged: true } } };
  }
  const token = pressed?.flow_token ?? "";
  const holder = await holderOf(config.settings.tryon.linkSigningKey, token, deps.now());
  const over = { status: 427, answer: { error_msg: FORM_EXPIRED } };
  if (holder === null) return over;
  const { form } = holder;
  if (pressed?.action !== "data_exchange") return { status: 200, answer: await opening(c, holder) };
  const answer = await answerToPress(c, holder, token, pressed.data);
  if (answer === null) {
    log.warn("whatsapp_form_unread", { form });
    return over;
  }
  log.info("whatsapp_form_answered", { form, screen: answer.screen, error: "error_message" in answer.data });
  return { status: 200, answer };
}

export function registerWhatsappFormsHook(app: App): void {
  app.openapi(formsHookRoute, async (c) => {
    const { config, deps, log } = c.var;
    const forms = config.settings.messaging.msg91?.forms ?? null;
    if (forms === null) return refuse(c, "not_found");
    const bytes = await cappedBody(c.req.raw, MAX_BODY_BYTES);
    const body = bytes === null ? "" : new TextDecoder().decode(bytes);
    const signature = `sha256=${await saltedHash(forms.appSecret, body)}`;
    if (bytes === null || !(await secretsMatch(c.req.header("X-Hub-Signature-256") ?? "", signature))) {
      log.warn("whatsapp_form_unsigned");
      await webhookRefused({ db: c.env.DB, alertOnce: deps.alertOnce, now: deps.now() }, "whatsapp_forms");
      return bare(432);
    }
    await webhookTaken(deps.resolveAlert, "whatsapp_forms");
    const request = await opened(c, forms.privateKey, body);
    if (request === null) return bare(421);
    const { status, answer } = await answerTo(c, request.body);
    return new Response(await request.seal(answer), { status, headers: { "Content-Type": "text/plain" } });
  });
}
