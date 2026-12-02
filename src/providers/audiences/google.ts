// Google's Customer Match list through the Data Manager API (docs/decisions/0355-converted-clients-audiences.md):
// audienceMembers:ingest adds a client and audienceMembers:remove takes one off, by their number hashed as Google takes
// it (E.164, SHA-256, hex), to the list in our Ads account. Ingest carries the Customer Match terms, accepted, and the
// client's consent, given by /book's line. The Worker signs in as our service account, as the conversions do. In test
// mode each request is validateOnly: Google checks it and changes nothing.

import type { GoogleSettings } from "../../config/conversions.ts";
import { googleSignIn } from "../google-service-account.ts";
import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import type { AudienceList, AudienceOutcome } from "./index.ts";

const TIMEOUT_MS = 10_000;
const MEMBERS_URL = "https://datamanager.googleapis.com/v1/audienceMembers";

/** Google's own words for a refusal, short, holding nothing of the person. */
function refusalOf(body: unknown, status: number): string {
  const error = (body as { error?: { message?: unknown; status?: unknown } } | null)?.error;
  const words = typeof error?.message === "string" ? error.message : "no message";
  return `${String(status)} ${typeof error?.status === "string" ? error.status : ""} ${words}`.slice(0, 300);
}

/** Whether Google said the list is not one our Ads account holds: it answers 400, but every call would fail. */
function listUnknown(body: unknown): boolean {
  const details = (body as { error?: { details?: unknown } } | null)?.error?.details;
  return (
    Array.isArray(details) &&
    details.some((detail: { fieldViolations?: unknown }) =>
      (Array.isArray(detail.fieldViolations) ? detail.fieldViolations : []).some(
        (violation: { reason?: unknown }) => violation.reason === "INVALID_USER_LIST_ID",
      ),
    )
  );
}

/** The list a request is for, in our Ads account, reached through the manager account where there is one. */
function destinationOf(settings: GoogleSettings & { readonly listId: string }) {
  return {
    operatingAccount: { accountType: "GOOGLE_ADS", accountId: settings.customerId },
    ...(settings.loginCustomerId === null
      ? {}
      : { loginAccount: { accountType: "GOOGLE_ADS", accountId: settings.loginCustomerId } }),
    productDestinationId: settings.listId,
  };
}

/** The request that adds one client, or takes one off, by their number's hash. */
function audienceRequest(
  settings: GoogleSettings & { readonly listId: string },
  hash: string,
  adding: boolean,
  testMode: boolean,
): Record<string, unknown> {
  return {
    destinations: [destinationOf(settings)],
    audienceMembers: [{ userData: { userIdentifiers: [{ phoneNumber: hash }] } }],
    encoding: "HEX",
    ...(adding
      ? {
          consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
          termsOfService: { customerMatchTermsOfServiceStatus: "ACCEPTED" },
        }
      : {}),
    validateOnly: testMode,
  };
}

export function createGoogleAudience(
  settings: GoogleSettings & { readonly listId: string },
  testMode: boolean,
  deps: VendorFetchDependencies & { readonly now: () => Date },
): AudienceList {
  const signIn = googleSignIn(settings.serviceAccount, deps, "google-data-manager");
  const call = async (hash: string, adding: boolean): Promise<AudienceOutcome> => {
    const signedIn = await signIn.bearer();
    if (typeof signedIn !== "string") return signedIn;
    const answer = await vendorFetch(
      deps,
      { vendor: "google-data-manager", step: adding ? "audience_add" : "audience_remove", timeoutMs: TIMEOUT_MS },
      `${MEMBERS_URL}:${adding ? "ingest" : "remove"}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${signedIn}` },
        body: JSON.stringify(audienceRequest(settings, hash, adding, testMode)),
      },
    );
    if (answer instanceof VendorUnreachable) return { kind: "retry", error: answer.message };
    if (answer.ok) return { kind: "done" };
    if (answer.status === 401) signIn.forget();
    const body: unknown = await answer.json().catch(() => null);
    const said = refusalOf(body, answer.status);
    // No access to the account, or a list or account Google does not know: every call would fail.
    if (answer.status === 403 || answer.status === 404 || listUnknown(body)) return { kind: "held", error: said };
    const passes = answer.status >= 500 || answer.status === 429 || answer.status === 401;
    return passes ? { kind: "retry", error: said } : { kind: "refused", error: said };
  };
  return {
    add: (hash) => call(hash, true),
    remove: (hash) => call(hash, false),
  };
}
