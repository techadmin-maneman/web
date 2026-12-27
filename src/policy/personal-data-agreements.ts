// What a client agreed to, as ./personal-data.ts answers for it: what their data export leaves out of each record, and
// what an erasure does to it.

import type { PersonalTable } from "./personal-data.ts";

export const AGREEMENTS: Readonly<Record<string, PersonalTable>> = {
  consents: {
    leftOut: ["id", "person_id", "ip_hash", "typed"],
    whyLeftOut:
      "Our key, a one-way hash of the network address it was given from, which reads as nothing, and our note of " +
      "whether the number had been proved.",
    erasure: { why: "Kept, as the record of what was agreed; the erasure adds a withdrawal of each." },
  },
  terms_acceptances: {
    leftOut: ["id", "person_id", "ip_hash"],
    whyLeftOut: "Our key, and a one-way hash of the network address it was given from, which reads as nothing.",
    erasure: { why: "Kept, as the record of the terms agreed to: their versions, where and when, nothing about them." },
  },
  own_patch_acceptances: {
    leftOut: ["person_id", "asked_for", "ask_event_id"],
    whyLeftOut: "Our keys: the client, the visit it was asked for at and the technician's phone's event.",
    erasure: { why: "Kept, as the terms agreed to are: which wording and when, nothing about them." },
  },
};
