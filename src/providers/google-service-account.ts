// Google's APIs as a service account of ours (docs/decisions/0288-attribution-and-conversions.md): a token the Worker
// asks Google for with a JWT signed by the account's key, kept until five minutes before it lapses. The conversions and
// the Converted clients lists sign in to the Data Manager API with it, and the ads' cost to Google Ads'.

import { toBase64Url } from "../lib/base64url.ts";
import { vendorFetch, VendorUnreachable, type Vendor, type VendorFetchDependencies } from "./vendor-fetch.ts";

const TIMEOUT_MS = 10_000;
const DATA_MANAGER = "https://www.googleapis.com/auth/datamanager";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface ServiceAccount {
  readonly clientEmail: string;
  readonly privateKey: string;
}

/** Why no token came: Google down or asked too often, to try again; or the key or account refused, to hold. */
interface NoToken {
  readonly kind: "retry" | "held";
  readonly error: string;
}

/** The account's PEM key, as WebCrypto takes it. */
async function signingKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s/g, "");
  const der = Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

const encoded = (part: object) => toBase64Url(new TextEncoder().encode(JSON.stringify(part)));

/** The JWT the service account asks for its token with. */
async function assertion(account: ServiceAccount, scope: string, now: Date): Promise<string> {
  const issued = Math.floor(now.getTime() / 1000);
  const unsigned = `${encoded({ alg: "RS256", typ: "JWT" })}.${encoded({
    iss: account.clientEmail,
    scope,
    aud: TOKEN_URL,
    iat: issued,
    exp: issued + 3600,
  })}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    await signingKey(account.privateKey),
    new TextEncoder().encode(unsigned),
  );
  return `${unsigned}.${toBase64Url(new Uint8Array(signature))}`;
}

export interface GoogleSignIn {
  /** The service account's token, asked for again five minutes before it lapses; why not, where Google gave none. */
  readonly bearer: () => Promise<string | NoToken>;
  /** Lets the token go, as Google refused it: the next call asks for another. */
  readonly forget: () => void;
}

export function googleSignIn(
  account: ServiceAccount,
  deps: VendorFetchDependencies & { readonly now: () => Date },
  vendor: Vendor,
  scope = DATA_MANAGER,
): GoogleSignIn {
  let token: { readonly value: string; readonly until: number } | null = null;
  return {
    async bearer() {
      const now = deps.now();
      if (token !== null && now.getTime() < token.until) return token.value;
      const answer = await vendorFetch(deps, { vendor, step: "token", timeoutMs: TIMEOUT_MS }, TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: await assertion(account, scope, now),
        }),
      });
      if (answer instanceof VendorUnreachable) return { kind: "retry", error: answer.message };
      const body = (await answer.json().catch(() => null)) as {
        access_token?: unknown;
        expires_in?: unknown;
        error?: unknown;
      } | null;
      if (!answer.ok || typeof body?.access_token !== "string") {
        const said = `token ${String(answer.status)} ${typeof body?.error === "string" ? body.error : ""}`.trim();
        // Google down, or asked too often, passes; a key deleted or disabled, or an account removed, will not.
        return answer.status >= 500 || answer.status === 429
          ? { kind: "retry", error: said }
          : { kind: "held", error: said };
      }
      const seconds = typeof body.expires_in === "number" ? body.expires_in : 3600;
      token = { value: body.access_token, until: now.getTime() + (seconds - 300) * 1000 };
      return token.value;
    },
    forget() {
      token = null;
    },
  };
}
