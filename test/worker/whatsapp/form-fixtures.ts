// What the tests of our forms inside WhatsApp share (booking-form*.test.ts, look-form.test.ts, questions-form.test.ts): WhatsApp's half of the
// forms' lock, as Meta's docs give it ("Implementing endpoints for Flows"), and a form open on a phone. Every name and
// number here is made up, and the key is made as each file runs.

import { plainSpaces } from "@maneman/web-kit/kept-whole";
import { expect } from "vitest";
import { bookingForm } from "../../../scripts/lib/booking-form.ts";
import { lookForm } from "../../../scripts/lib/look-form.ts";
import { questionsForm } from "../../../scripts/lib/questions-form.ts";
import type { Settings } from "../../../src/config/settings.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import type { FormAnswer } from "../../../src/domain/whatsapp/form-answer.ts";
import { formToken, type WhatsappForm } from "../../../src/domain/whatsapp/form-token.ts";
import type { Dependencies } from "../../../src/dependencies.ts";
import type { PhotoLock } from "../../../src/lib/form-photo.ts";
import type { MessagingProvider } from "../../../src/providers/messaging/index.ts";
import { appFor, fakeDependencies, fakeQueue, LOCAL_SETTINGS, NOW, request } from "../helpers.ts";

const APP_SECRET = "a-meta-app-secret-for-tests";
export const MOBILE = "+919810000002";

const encoder = new TextEncoder();

/** Our lock: the private key as its secret holds it, and the public one WhatsApp locks with. */
export interface Lock {
  readonly privateKey: string;
  readonly publicKey: CryptoKey;
}

const base64 = (bytes: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))));
const bytesOf = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** A key file's text: its base64 in lines, between its first and last line. */
function pemOf(bytes: ArrayBuffer): string {
  const [first, last] = ["BEGIN", "END"].map((word) => `-----${word} ${["PRIVATE", "KEY"].join(" ")}-----`);
  return [first, ...(base64(bytes).match(/.{1,64}/g) ?? []), last, ""].join("\n");
}

export async function newLock(): Promise<Lock> {
  const rsa = { name: "RSA-OAEP", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
  const pair = (await crypto.subtle.generateKey(rsa, true, ["encrypt", "decrypt"])) as CryptoKeyPair;
  const pkcs8 = (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer;
  return { privateKey: pemOf(pkcs8), publicKey: pair.publicKey };
}

/** MSG91's settings with the forms on, each form by its ID. */
export const formsOn = (lock: Lock): NonNullable<Settings["messaging"]["msg91"]> => ({
  authKey: "msg91-key",
  integratedNumber: "919800000000",
  webhookToken: "an-msg91-webhook-token-of-thirty-two-chars",
  forms: {
    privateKey: lock.privateKey,
    appSecret: APP_SECRET,
    booking: { en: "form-en", hi: "form-hi" },
    look: { en: "look-en", hi: "look-hi" },
    questions: { en: "questions-en", hi: "questions-hi" },
  },
});

/** A request locked as WhatsApp locks one, and the way to read the answer, its words with plain spaces. */
export async function locked(lock: Lock, body: unknown) {
  const raw = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  const said = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, encoder.encode(JSON.stringify(body)));
  const envelope = {
    encrypted_flow_data: base64(said),
    encrypted_aes_key: base64(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, lock.publicKey, raw)),
    initial_vector: base64(iv),
  };
  const read = async (answer: string): Promise<unknown> => {
    const turned = iv.map((byte) => ~byte);
    const told = await crypto.subtle.decrypt({ name: "AES-GCM", iv: turned }, aes, bytesOf(answer));
    return JSON.parse(plainSpaces(new TextDecoder().decode(told))) as unknown;
  };
  return { envelope, read };
}

/** A body's signature, as WhatsApp signs it with the Meta app's secret. */
export async function signed(body: string, secret = APP_SECRET): Promise<string> {
  const hmac = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), hmac, false, ["sign"]);
  const made = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(body)));
  return `sha256=${[...made].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export interface FormOptions {
  /** Which form: the booking form unless said. */
  readonly form?: WhatsappForm;
  readonly language?: ChatLanguage;
  readonly mobile?: string;
  readonly now?: Date;
  readonly settings?: Partial<Settings>;
  readonly deps?: Partial<Dependencies>;
  readonly bindings?: Record<string, unknown>;
}

/** What the number's chat was told, and the provider that tells it. */
export function fakeChat(): { readonly told: string[]; readonly messaging: MessagingProvider } {
  const told: string[] = [];
  return {
    told,
    messaging: {
      send: () => Promise.resolve({ ok: true, providerMessageId: "wa-template" }),
      connection: () => Promise.resolve({ open: true }),
      reply: (_to, text) => {
        told.push(text);
        return Promise.resolve({ ok: true, providerMessageId: `wa-${String(told.length)}` });
      },
    },
  };
}

/** Posts to the forms' endpoint, as WhatsApp does. */
export const posted = (
  lock: Lock,
  body: string,
  headers: Record<string, string>,
  { now = NOW, settings = {}, deps = {}, bindings = {} }: FormOptions = {},
) =>
  request(
    appFor("local", fakeDependencies({ now: () => now, ...deps }), {
      messaging: { ...LOCAL_SETTINGS.messaging, msg91: formsOn(lock) },
      ...settings,
    }),
    "/api/hooks/whatsapp-forms",
    { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body },
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue(), RENDER_QUEUE: fakeQueue(), ...bindings },
  );

/** What WhatsApp says, signed and locked: the answer's status, and what it says. */
export async function says(lock: Lock, said: object, options: FormOptions = {}) {
  const { envelope, read } = await locked(lock, { version: "3.0", ...said });
  const body = JSON.stringify(envelope);
  const answer = await posted(lock, body, { "X-Hub-Signature-256": await signed(body) }, options);
  return { status: answer.status, said: await read(await answer.text()) };
}

/** The token a form was sent with, at noon. */
export const tokenFor = (options: FormOptions = {}): Promise<string> =>
  formToken(
    LOCAL_SETTINGS.tryon.linkSigningKey,
    { form: options.form ?? "book", mobileE164: options.mobile ?? MOBILE, language: options.language ?? "en" },
    NOW,
  );

/** A photograph as WhatsApp sends one in a form: the locked file on its servers, and what the form says of it. */
export async function photoSent(photo: Uint8Array, url = "https://mmg.whatsapp.net/v/t62/a-photo.enc") {
  const [key, macKey, iv] = [32, 32, 16].map((length) => crypto.getRandomValues(new Uint8Array(length)));
  if (key === undefined || macKey === undefined || iv === undefined) throw new Error("no keys");
  const hash = async (bytes: Uint8Array) => base64(await crypto.subtle.digest("SHA-256", bytes));
  const aes = await crypto.subtle.importKey("raw", key, "AES-CBC", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, aes, photo));
  const hmac = await crypto.subtle.importKey("raw", macKey, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", hmac, Uint8Array.from([...iv, ...ciphertext])));
  const file = Uint8Array.from([...ciphertext, ...mac.subarray(0, 10)]);
  const lock: PhotoLock = {
    encrypted_hash: await hash(file),
    iv: base64(iv),
    encryption_key: base64(key),
    hmac_key: base64(macKey),
    plaintext_hash: await hash(photo),
  };
  return { file, lock, sent: { media_id: "790", cdn_url: url, file_name: "me.jpg", encryption_metadata: lock } };
}

/** What the form's file says a screen is given. */
function namesGiven(form: WhatsappForm, id: string): string[] {
  const file = {
    book: () => bookingForm("en"),
    look: () => lookForm("en", () => ""),
    questions: () => questionsForm("en", () => ""),
  }[form]();
  const { screens } = file as { screens: { id: string; data: object }[] };
  return Object.keys(screens.find((screen) => screen.id === id)?.data ?? {}).sort();
}

/**
 * A button pressed in the form, and the screen it is answered with, which is given all its file says and no more, but for
 * a name the address starts with only where we know one.
 */
export async function press(lock: Lock, data: object, options: FormOptions = {}): Promise<FormAnswer> {
  const token = await tokenFor(options);
  const { status, said } = await says(lock, { action: "data_exchange", flow_token: token, data }, options);
  if (status !== 200) throw new Error(`the form answered ${String(status)}`);
  const answer = said as FormAnswer;
  if (answer.screen === "ADDRESS" && answer.data.name === undefined) return answer;
  expect(
    Object.keys(answer.data)
      .filter((name) => name !== "error_message")
      .sort(),
  ).toEqual(
    answer.screen === "SUCCESS" ? ["extension_message_response"] : namesGiven(options.form ?? "book", answer.screen),
  );
  return answer;
}
