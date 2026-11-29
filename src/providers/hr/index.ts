// Frappe HR, for staff records and leave (docs/hr/frappe-hr-design.md), behind an interface: only this file knows which
// implementation runs, and only frappe.ts knows Frappe. Staging and production share the one site, so the Frappe
// implementation holds staging to Test employees itself: no caller can step around it.

import type { FrappeSettings } from "../../config/hr-settings.ts";
import { hmacBase64, secretsMatch } from "../../lib/hash.ts";
import type { VendorFetchDependencies } from "../vendor-fetch.ts";
import { createFrappeHr } from "./frappe.ts";
import { createStubHr } from "./stub.ts";

import type { HrProvider } from "./types.ts";

export * from "./types.ts";

/** Whether Frappe signed the body: X-Frappe-Webhook-Signature is base64 HMAC-SHA256 of it under the webhook secret. */
export async function signedByFrappe(secret: string, body: string, signature: string): Promise<boolean> {
  if (signature === "") return false;
  return secretsMatch(signature, await hmacBase64(secret, body));
}

export function createHrProvider(
  kind: "frappe" | "stub" | "none",
  settings: FrappeSettings | null,
  deps: VendorFetchDependencies,
): HrProvider | null {
  if (kind === "none") return null;
  if (kind === "stub") return createStubHr();
  if (settings === null) throw new Error('HR_PROVIDER is "frappe" with no Frappe settings');
  return createFrappeHr(settings, deps);
}
