// What the tests of the booking form inside WhatsApp share (booking-form*.test.ts): WhatsApp's half of the form's lock,
// as Meta's docs give it ("Implementing endpoints for Flows"), and a form open on a phone. Every name and number here is
// made up, and the key is made as each file runs.

import { expect } from "vitest";
import { bookingForm } from "../../../scripts/lib/booking-form.ts";
import type { Settings } from "../../../src/config/settings.ts";
import type { ChatLanguage } from "../../../src/config/whatsapp-menu.ts";
import { bookingFormToken } from "../../../src/domain/whatsapp/booking-form-token.ts";
import type { FormAnswer } from "../../../src/domain/whatsapp/booking-form.ts";
import type { Dependencies } from "../../../src/dependencies.ts";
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
  forms: { privateKey: lock.privateKey, appSecret: APP_SECRET, booking: { en: "form-en", hi: "form-hi" } },
});

/** A request locked as WhatsApp locks one, and the way to read the answer. */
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
    return JSON.parse(new TextDecoder().decode(told)) as unknown;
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
    { CRM_QUEUE: fakeQueue(), MESSAGE_QUEUE: fakeQueue(), ...bindings },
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
  bookingFormToken(
    LOCAL_SETTINGS.tryon.linkSigningKey,
    { mobileE164: options.mobile ?? MOBILE, language: options.language ?? "en" },
    NOW,
  );

/** What the form's file says a screen is given. */
function namesGiven(id: string): string[] {
  const { screens } = bookingForm("en") as { screens: { id: string; data: object }[] };
  return Object.keys(screens.find((screen) => screen.id === id)?.data ?? {}).sort();
}

/** A button pressed in the form, and the screen it is answered with, which is given all its file says and no more. */
export async function press(lock: Lock, data: object, options: FormOptions = {}): Promise<FormAnswer> {
  const token = await tokenFor(options);
  const { status, said } = await says(lock, { action: "data_exchange", flow_token: token, data }, options);
  if (status !== 200) throw new Error(`the form answered ${String(status)}`);
  const answer = said as FormAnswer;
  expect(
    Object.keys(answer.data)
      .filter((name) => name !== "error_message")
      .sort(),
  ).toEqual(answer.screen === "SUCCESS" ? ["extension_message_response"] : namesGiven(answer.screen));
  return answer;
}
