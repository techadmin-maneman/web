// Our forms inside WhatsApp, booking (docs/decisions/0376-booking-inside-whatsapp.md), the try-on
// (docs/decisions/0379-the-try-on-inside-whatsapp.md) and the questions before a visit
// (docs/decisions/0385-the-questions-before-a-visit.md), given to WhatsApp (docs/provisioning.md, 12a): each step is run
// once, with a Meta token that lasts an hour.
//
//   node scripts/ops/whatsapp-forms.ts --form look --print en
//   node --env-file=.env.whatsapp-forms scripts/ops/whatsapp-forms.ts --key .env.whatsapp-form-key.pem
//   node --env-file=.env.whatsapp-forms scripts/ops/whatsapp-forms.ts --form book --make staging
//   node --env-file=.env.whatsapp-forms scripts/ops/whatsapp-forms.ts --publish <form ID> --publish <form ID>
//   node --env-file=.env.whatsapp-forms scripts/ops/whatsapp-forms.ts --form book --replace en:<form ID>
//
// --print shows a form's file. --key gives WhatsApp the public half of the private key in the file, which locks what
// people fill in; the number has one key, so staging and production hold the same private one. --make makes a form for
// an environment, in English and in Hindi, as drafts, and prints each one's ID, where to look at it, and anything
// WhatsApp says is wrong with it. --replace gives a draft the form's file now, in a language, its ID kept, and prints
// anything WhatsApp says is wrong with it. --publish publishes drafts; a published form never changes. The IDs then go in
// BOOKING_FORMS (src/config/whatsapp-forms.ts), LOOK_FORMS (src/config/look-form.ts) or QUESTIONS_FORMS
// (src/config/questions-form.ts).
//
// META_FORMS_TOKEN, META_APP_ID, WHATSAPP_ACCOUNT_ID and WHATSAPP_PHONE_ID are read from the env file, and neither the
// token nor the key is ever printed.

import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { SURFACE_HOSTS } from "../../src/config/environments.ts";
import type { PresetId } from "../../src/config/presets.ts";
import { WHATSAPP_FORMS_PATH } from "../../src/config/whatsapp-forms.ts";
import type { ChatLanguage } from "../../src/config/whatsapp-menu.ts";
import { GRAPH_VERSION } from "../../src/providers/conversions/meta.ts";
import type { WhatsappForm } from "../../src/domain/whatsapp/form-token.ts";
import { CLIENT_STAGES } from "../../src/policy/hair-profile.ts";
import { bookingForm } from "../lib/booking-form.ts";
import { lookForm } from "../lib/look-form.ts";
import { questionsForm, type PictureOf as StagePictureOf } from "../lib/questions-form.ts";
import { requiredEnv } from "../lib/zoho-script-client.ts";

const LANGUAGES: readonly ChatLanguage[] = ["en", "hi"];

const pictureOf = (look: PresetId): string => readFileSync(`site/src/assets/look-${look}.jpg`).toString("base64");

/** The app's own photographs, numbered as the scale counts: the first stage a client may choose is III. */
const stagePictureOf: StagePictureOf = (choice) =>
  readFileSync(
    choice === "not_sure"
      ? "scripts/lib/not-sure.jpg"
      : `packages/brand/stages/stage-${String(CLIENT_STAGES.indexOf(choice) + 3)}.jpg`,
  ).toString("base64");

/** Each form: its name and kind at WhatsApp, and its file. */
const FORMS = {
  book: { name: "Booking", category: "APPOINTMENT_BOOKING", file: bookingForm },
  look: { name: "Try-on", category: "OTHER", file: (language: ChatLanguage) => lookForm(language, pictureOf) },
  questions: {
    name: "Questions",
    category: "OTHER",
    file: (language: ChatLanguage) => questionsForm(language, stagePictureOf),
  },
} as const satisfies Readonly<Record<WhatsappForm, object>>;
type Form = (typeof FORMS)[WhatsappForm];

const { values } = parseArgs({
  options: {
    form: { type: "string" },
    print: { type: "string" },
    key: { type: "string" },
    make: { type: "string" },
    publish: { type: "string", multiple: true },
    replace: { type: "string", multiple: true },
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
async function meta(path: string, body?: URLSearchParams | FormData | object): Promise<Answer> {
  const form = body instanceof URLSearchParams || body instanceof FormData;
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
async function makeForm(form: Form, environment: "staging" | "production", language: ChatLanguage): Promise<void> {
  const made = await meta(`${requiredEnv("WHATSAPP_ACCOUNT_ID")}/flows`, {
    name: `${form.name}, ${language}, ${environment}, ${new Date().toISOString().slice(0, 16)}`,
    categories: [form.category],
    endpoint_uri: `https://${SURFACE_HOSTS[environment].public}${WHATSAPP_FORMS_PATH}`,
    flow_json: JSON.stringify(form.file(language)),
  });
  if (made.id === undefined) throw new Error("Meta gave the form no ID");
  await meta(made.id, { application_id: requiredEnv("META_APP_ID") });
  const { preview } = await meta(`${made.id}?fields=preview.invalidate(false)`);
  console.log(`${environment} ${language}: ${made.id}  ${preview?.preview_url ?? ""}`);
  for (const wrong of made.validation_errors ?? []) console.log(`  ${JSON.stringify(wrong)}`);
}

/** A draft given the form's file now, in a language, under the ID it has; WhatsApp refuses it for a published one. */
async function replaceFile(form: Form, asked: string): Promise<void> {
  const [language, id, ...more] = asked.split(":");
  if ((language !== "en" && language !== "hi") || id === undefined || !/^\d+$/.test(id) || more.length > 0) {
    throw new Error(`--replace takes en:<form ID> or hi:<form ID>, not ${asked}`);
  }
  const file = new FormData();
  file.set("name", "flow.json");
  file.set("asset_type", "FLOW_JSON");
  file.set("file", new Blob([JSON.stringify(form.file(language))], { type: "application/json" }), "flow.json");
  const replaced = await meta(`${id}/assets`, file);
  console.log(`${id} (${language}): file replaced`);
  for (const wrong of replaced.validation_errors ?? []) console.log(`  ${JSON.stringify(wrong)}`);
}

async function publish(id: string): Promise<void> {
  await meta(`${id}/publish`, {});
  console.log(`${id}: published`);
}

const isForm = (name: string | undefined): name is WhatsappForm => name !== undefined && Object.hasOwn(FORMS, name);
const form = isForm(values.form) ? FORMS[values.form] : null;
if (form !== null && (values.print === "en" || values.print === "hi")) {
  console.log(JSON.stringify(form.file(values.print), null, 2));
} else if (values.key !== undefined) {
  await giveKey(values.key);
} else if (form !== null && (values.make === "staging" || values.make === "production")) {
  for (const language of LANGUAGES) await makeForm(form, values.make, language);
} else if (form !== null && values.replace !== undefined) {
  for (const asked of values.replace) await replaceFile(form, asked);
} else if (values.publish !== undefined) {
  for (const id of values.publish) await publish(id);
} else {
  console.error(
    "--form book|look|questions with --print en|hi, --make staging|production or --replace en|hi:<form ID>; " +
      "or --key <file>, or --publish <form ID>",
  );
  process.exit(2);
}
