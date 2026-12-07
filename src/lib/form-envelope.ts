// The envelope a WhatsApp form's requests come in, as Meta's docs give it ("Implementing endpoints for Flows"): the
// request is locked with a one-time AES key, the key itself with our public RSA key, and the answer goes back locked
// with the same AES key and the request's nonce, every bit of it turned over.

/** A request as WhatsApp posts it, each part base64. */
export interface FormEnvelope {
  readonly encrypted_flow_data: string;
  readonly encrypted_aes_key: string;
  readonly initial_vector: string;
}

/** A request opened: what it says, and the way to lock the answer to it. */
export interface OpenedForm {
  readonly body: unknown;
  readonly seal: (answer: unknown) => Promise<string>;
}

const encoder = new TextEncoder();

/** Bytes as base64, a piece at a time, since a long answer is more arguments than one call takes. */
function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return btoa(text);
}

const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** Our private key, from the PKCS #8 file's text; rejects where it is not one. */
export async function formKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  return crypto.subtle.importKey("pkcs8", fromBase64(body), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
}

/** Opens a request; null where our key does not open it, or what it holds is not JSON. */
export async function openForm(key: CryptoKey, envelope: FormEnvelope): Promise<OpenedForm | null> {
  try {
    const raw = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, key, fromBase64(envelope.encrypted_aes_key));
    const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    const iv = fromBase64(envelope.initial_vector);
    const said = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aes, fromBase64(envelope.encrypted_flow_data));
    const turned = iv.map((byte) => byte ^ 0xff);
    return {
      body: JSON.parse(new TextDecoder().decode(said)) as unknown,
      seal: async (answer) => {
        const told = encoder.encode(JSON.stringify(answer));
        return toBase64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: turned }, aes, told)));
      },
    };
  } catch {
    return null;
  }
}
