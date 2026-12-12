// A push's words, sealed so that only the phone reads them (RFC 8291, over RFC 8188's aes128gcm): the browser's push
// service carries them and cannot. One record holds them whole.

import { fromBase64Url } from "../lib/base64url.ts";

/** A subscription's own keys, as the phone gave them, base64url: its public key, and the secret it shares with us. */
export interface PushKeys {
  readonly p256dh: string;
  readonly auth: string;
}

const KEY_BYTES = 65;
const AUTH_BYTES = 16;
const SALT_BYTES = 16;
/** The record size the header names: the whole message is in one. */
const RECORD_BYTES = 4096;

/** The phone's keys as bytes; null for anything that is not a subscription's. */
function keyBytes({ p256dh, auth }: PushKeys): { readonly phone: Uint8Array; readonly secret: Uint8Array } | null {
  const phone = fromBase64Url(p256dh);
  const secret = fromBase64Url(auth);
  if (phone?.length !== KEY_BYTES || phone[0] !== 4 || secret?.length !== AUTH_BYTES) return null;
  return { phone, secret };
}

/** Whether a phone's keys are a subscription's. */
export const arePushKeys = (keys: PushKeys): boolean => keyBytes(keys) !== null;

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const encoder = new TextEncoder();

function joined(...parts: readonly Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

async function derived(salt: Uint8Array, from: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", from, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** A key pair and a salt of this message's own, fresh for each. */
export interface Sealing {
  readonly pair: CryptoKeyPair;
  readonly salt: Uint8Array;
}

async function freshSealing(): Promise<Sealing> {
  // Workers type a generated key as one key or a pair; an ECDH one is a pair.
  const pair = (await crypto.subtle.generateKey(ECDH, true, ["deriveBits"])) as CryptoKeyPair;
  return { pair, salt: crypto.getRandomValues(new Uint8Array(SALT_BYTES)) };
}

/** The body of a push that says `text` to the phone of those keys; null where they are no subscription's. */
export async function sealedPush(text: string, keys: PushKeys, sealing?: Sealing): Promise<Uint8Array | null> {
  const to = keyBytes(keys);
  if (to === null) return null;
  const { pair, salt } = sealing ?? (await freshSealing());
  let phone: CryptoKey;
  try {
    phone = await crypto.subtle.importKey("raw", to.phone, ECDH, false, []);
  } catch {
    // Sixty-five bytes that are no point on the curve.
    return null;
  }
  const ours = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "ECDH", public: phone } as SubtleCryptoDeriveKeyAlgorithm,
      pair.privateKey,
      256,
    ),
  );
  const info = joined(encoder.encode("WebPush: info\0"), to.phone, ours);
  const material = await derived(to.secret, shared, info, 32);
  const [cek, nonce] = await Promise.all([
    derived(salt, material, encoder.encode("Content-Encoding: aes128gcm\0"), 16),
    derived(salt, material, encoder.encode("Content-Encoding: nonce\0"), 12),
  ]);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // The 2 marks the last record.
  const plain = joined(encoder.encode(text), new Uint8Array([2]));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, plain));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD_BYTES);
  return joined(salt, size, new Uint8Array([ours.length]), ours, sealed);
}
