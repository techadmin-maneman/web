// A photograph sent in one of our forms inside WhatsApp, as Meta's docs give it ("Media upload components"): a locked file
// on WhatsApp's servers, and what opens it. The file is AES-256-CBC's ciphertext, then the first ten bytes of an
// HMAC-SHA256 over the nonce and the ciphertext; two hashes say the file, and the photograph in it, came whole.

import { fromBase64, toBase64 } from "./base64.ts";

/** What opens a photograph, each part base64, as WhatsApp names them. */
export interface PhotoLock {
  readonly encrypted_hash: string;
  readonly iv: string;
  readonly encryption_key: string;
  readonly hmac_key: string;
  readonly plaintext_hash: string;
}

const MAC_BYTES = 10;

const hashOf = async (bytes: Uint8Array): Promise<string> =>
  toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));

/** The first bytes of the file's HMAC, which it must end with. */
async function macOf(key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array): Promise<Uint8Array> {
  const signing = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = new Uint8Array(iv.length + ciphertext.length);
  signed.set(iv);
  signed.set(ciphertext, iv.length);
  return new Uint8Array(await crypto.subtle.sign("HMAC", signing, signed)).subarray(0, MAC_BYTES);
}

/** The photograph in a locked file; null where the file is not the one its lock is for. */
export async function openPhoto(file: Uint8Array, lock: PhotoLock): Promise<Uint8Array | null> {
  try {
    if ((await hashOf(file)) !== lock.encrypted_hash) return null;
    const iv = fromBase64(lock.iv);
    const ciphertext = file.subarray(0, -MAC_BYTES);
    const mac = file.subarray(-MAC_BYTES);
    const expected = await macOf(fromBase64(lock.hmac_key), iv, ciphertext);
    if (!expected.every((byte, index) => byte === mac[index])) return null;
    const key = await crypto.subtle.importKey("raw", fromBase64(lock.encryption_key), "AES-CBC", false, ["decrypt"]);
    const photo = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv }, key, ciphertext));
    return (await hashOf(photo)) === lock.plaintext_hash ? photo : null;
  } catch {
    return null;
  }
}
