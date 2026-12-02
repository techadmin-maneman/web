// Meta's customer-list custom audience through its Marketing API (docs/decisions/0355-converted-clients-audiences.md):
// POST /{audience}/users adds a client and DELETE takes one off, by their number hashed as Meta takes it (the digits
// with the country code, SHA-256, hex), under the token of a system user that may manage our ad account. Meta has no
// test mode for a list: staging writes to staging's own (the guard holds each environment to its own).

import { vendorFetch, VendorUnreachable, type VendorFetchDependencies } from "../vendor-fetch.ts";
import { accountRefused, GRAPH_VERSION, passing, refusalOf } from "../conversions/meta.ts";
import type { AudienceList, AudienceOutcome } from "./index.ts";

const TIMEOUT_MS = 10_000;

/** Meta's codes for too many calls to the ad account's audiences, which pass by themselves. */
const AUDIENCE_RATE_CODES: ReadonlySet<unknown> = new Set([80003, 80004]);

/** One client, as the users edge takes them under a single key: one batch of one, its session made up for the call. */
function usersPayload(hash: string, session: number): Record<string, unknown> {
  return {
    payload: { schema: "PHONE_SHA256", data: [hash] },
    session: { session_id: session, batch_seq: 1, last_batch_flag: true, estimated_num_total: 1 },
  };
}

export function createMetaAudience(
  audience: { readonly id: string; readonly token: string },
  deps: VendorFetchDependencies,
): AudienceList {
  const call = async (hash: string, adding: boolean): Promise<AudienceOutcome> => {
    const body = {
      ...usersPayload(hash, crypto.getRandomValues(new Uint32Array(1))[0] ?? 1),
      access_token: audience.token,
    };
    const answer = await vendorFetch(
      deps,
      { vendor: "meta", step: adding ? "audience_add" : "audience_remove", timeoutMs: TIMEOUT_MS },
      `https://graph.facebook.com/${GRAPH_VERSION}/${audience.id}/users`,
      {
        method: adding ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    // A member added twice is one member: a call that got no answer is simply made again.
    if (answer instanceof VendorUnreachable) return { kind: "retry", error: answer.message };
    if (answer.ok) return { kind: "done" };
    const refusal: unknown = await answer.json().catch(() => null);
    // Meta may quote a token it could not read back: never kept, logged or raised as an alert.
    const said = refusalOf(refusal, answer.status)
      .replaceAll(audience.token, "[token]")
      .replace(/EAA[A-Za-z0-9]{8,}/g, "[token]");
    const code = (refusal as { error?: { code?: unknown } } | null)?.error?.code;
    if (passing(refusal, answer.status) || AUDIENCE_RATE_CODES.has(code)) return { kind: "retry", error: said };
    return accountRefused(refusal, answer.status) ? { kind: "held", error: said } : { kind: "refused", error: said };
  };
  return {
    add: (hash) => call(hash, true),
    remove: (hash) => call(hash, false),
  };
}
