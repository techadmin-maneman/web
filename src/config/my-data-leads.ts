// The readable copy's parts for what we kept as we followed someone up before their first fit (./my-data.ts;
// docs/decisions/0413-leads-for-growth.md).

import { text, time, words, type Part } from "./my-data-fields.ts";

export const LEAD_PARTS = {
  lead_contacts: {
    title: "When we were in touch before your first fit",
    fields: { way: words("How"), outcome: words("What came of it"), at: time("When") },
  },
  lead_follow_ups: {
    title: "When we are to contact you next",
    fields: {
      at: time("When"),
      set_at: time("Set"),
      lost_reason: words("Why you held back"),
      lost_objection: text("Why you held back, as we noted it"),
    },
  },
  lead_owners: { title: "Your contact in our team", fields: { since: time("Since") } },
} satisfies Readonly<Record<string, Part>>;
