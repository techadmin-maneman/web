// Referrals' calls to mm-api: the held grants and each decided, the referrers, and the partners. Each is the console's
// client's (../api.ts), one function a route, so a call is found, and changed, in one place.

import { client, type PartnerTerms, type TakenOff } from "../api.ts";

export const referralsApi = {
  held: () => client.get("/api/referrals/held"),
  /** Released, with no reason; or refused, with one the server keeps (src/policy/decision-reasons.ts). */
  decideReferral: (id: string, decision: "approve" | "reject", reason: string | null) =>
    client.post("/api/referrals/{id}/decision", { path: { id }, body: { decision, reason } }),
  /** A page of referrers, the busiest first: the first, or the one `cursor` names. */
  referrers: (cursor?: string) => client.get("/api/referrers", { query: { cursor } }),
  partners: () => client.get("/api/referral-channels"),
  addPartner: (terms: PartnerTerms) => client.post("/api/referral-channels", { body: terms }),
  changePartner: (id: string, terms: PartnerTerms) =>
    client.patch("/api/referral-channels/{id}", { path: { id }, body: terms }),
  /** With `undo`, and not paused, that pause alone is taken off. */
  pausePartner: (id: string, paused: boolean, undo?: TakenOff) =>
    client.post("/api/referral-channels/{id}/pause", { path: { id }, body: { paused, undo } }),
};
