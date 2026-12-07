// The booking form inside WhatsApp, given to WhatsApp (docs/decisions/0376-booking-inside-whatsapp.md; docs/provisioning.md,
// 12a): each step is run once, with a Meta token that lasts an hour.
//
//   node scripts/ops/whatsapp-forms.ts --print en
//   node --env-file=.env.whatsapp-forms scripts/ops/whatsapp-forms.ts --key .env.whatsapp-form-key.pem
//   node --env-file=.env.whatsapp-forms scripts/ops/whatsapp-forms.ts --make staging
//   node --env-file=.env.whatsapp-forms scripts/ops/whatsapp-forms.ts --publish <form ID> --publish <form ID>
//
// --print shows the form's file. --key gives WhatsApp the public half of the private key in the file, which locks what
// people fill in; the number has one key, so staging and production hold the same private one. --make makes an
// environment's two forms, English and Hindi, as drafts, and prints each one's ID, where to look at it, and anything
// WhatsApp says is wrong with it. --publish publishes drafts; a published form never changes. The IDs then go in
// BOOKING_FORMS (src/config/whatsapp-forms.ts).
//
// META_FORMS_TOKEN, META_APP_ID, WHATSAPP_ACCOUNT_ID and WHATSAPP_PHONE_ID are read from the env file, and neither the
// token nor the key is ever printed.

import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { SURFACE_HOSTS } from "../../src/config/environments.ts";
import { WHATSAPP_FORMS_PATH } from "../../src/config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../src/config/whatsapp-menu.ts";
import { GRAPH_VERSION } from "../../src/providers/conversions/meta.ts";
import { bookingForm } from "../lib/booking-form.ts";
import { requiredEnv } from "../lib/zoho-script-client.ts";

const LANGUAGES: readonly ChatLanguage[] = ["en", "hi"];

const { values } = parseArgs({
  options: {
    print: { type: "string" },
    key: { type: "string" },
    make: { type: "string" },
    publish: { type: "string", multiple: true },
  },
});

const Answer = z.looseObject({
  id: z.string().optional(),
  success: z.boolean().optional(),
  error: z.looseObject({ message: z.string(), error_user_msg: z.string().optional() }).optional(),
  validation_errors: z.array(z.unknown()).optional(),
  preview: z.looseObject({ preview_url: z.string() }).optional(),
});
type Answer = z.infer<typeof Answer>;

/** A call to Meta; it stops the script with Meta's own words where Meta refuses it. */
async function meta(path: string, body?: URLSearchParams | object): Promise<Answer> {
  const form = body instanceof URLSearchParams;
  const answer = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${requiredEnv("META_FORMS_TOKEN")}`,
      ...(form || body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
  });
  const read = Answer.parse(await answer.json());
  if (!answer.ok || read.error !== undefined) {
    const why = read.error?.error_user_msg ?? read.error?.message ?? String(answer.status);
    // Meta's words may quote the token back.
    throw new Error(`Meta refused: ${why.replaceAll(requiredEnv("META_FORMS_TOKEN"), "(the token)")}`);
  }
  return read;
}

/** Gives WhatsApp our public key, made from the private one in the file. */
async function giveKey(file: string): Promise<void> {
  const publicKey = createPublicKey(createPrivateKey(readFileSync(file, "utf8")));
  const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const phone = requiredEnv("WHATSAPP_PHONE_ID");
  await meta(`${phone}/whatsapp_business_encryption`, new URLSearchParams({ business_public_key: pem }));
  console.log("key given");
}

/** An environment's form in a language, made as a draft. */
async function makeForm(environment: "staging" | "production", language: ChatLanguage): Promise<void> {
  const made = await meta(`${requiredEnv("WHATSAPP_ACCOUNT_ID")}/flows`, {
    name: `Booking, ${language}, ${environment}, ${new Date().toISOString().slice(0, 16)}`,
    categories: ["APPOINTMENT_BOOKING"],
    endpoint_uri: `https://${SURFACE_HOSTS[environment].public}${WHATSAPP_FORMS_PATH}`,
    flow_json: JSON.stringify(bookingForm(language)),
  });
  if (made.id === undefined) throw new Error("Meta gave the form no ID");
  await meta(made.id, { application_id: requiredEnv("META_APP_ID") });
  const { preview } = await meta(`${made.id}?fields=preview.invalidate(false)`);
  console.log(`${environment} ${language}: ${made.id}  ${preview?.preview_url ?? ""}`);
  for (const wrong of made.validation_errors ?? []) console.log(`  ${JSON.stringify(wrong)}`);
}

async function publish(id: string): Promise<void> {
  await meta(`${id}/publish`, {});
  console.log(`${id}: published`);
}

if (values.print === "en" || values.print === "hi") {
  console.log(JSON.stringify(bookingForm(values.print), null, 2));
} else if (values.key !== undefined) {
  await giveKey(values.key);
} else if (values.make === "staging" || values.make === "production") {
  for (const language of LANGUAGES) await makeForm(values.make, language);
} else if (values.publish !== undefined) {
  for (const id of values.publish) await publish(id);
} else {
  console.error("--print en|hi, --key <file>, --make staging|production or --publish <form ID>");
  process.exit(2);
}
