// What we keep as Growth follow someone up before their first fit (docs/decisions/0413-leads-for-growth.md): what their
// data export leaves out, and what an erasure does, for ./personal-data.ts.

import type { PersonalTable } from "./personal-data.ts";

export const LEAD_TABLES: Readonly<Record<string, PersonalTable>> = {
  lead_owners: {
    leftOut: ["person_id", "email", "assigned_by"],
    whyLeftOut: "Our key; the work e-mail of who follows them up, and who gave or moved them.",
    erasure: { deletes: true, why: "Deleted: nobody follows up an erased record." },
  },
  lead_contacts: {
    leftOut: ["id", "person_id", "note", "logged_by"],
    whyLeftOut: "Our keys, staff's own note of what was said, and who logged it.",
    erasure: { deletes: true, why: "Deleted: what was said as we followed them up." },
  },
  lead_follow_ups: {
    leftOut: ["person_id", "why", "set_by"],
    whyLeftOut: "Our key, whether it was set with a contact or as the day to try them again, and who set it.",
    erasure: { deletes: true, why: "Deleted: nobody contacts an erased record." },
  },
  current_patches: {
    leftOut: ["id", "person_id", "appointment_id", "recorded_from", "recorded_by"],
    whyLeftOut:
      "Our keys: each record's, the client's and the visit's it was recorded at; and where it was recorded, with the member of staff who did.",
    erasure: { deletes: true, why: "Deleted: what they wear, and that they asked not to be called about it." },
  },
};
