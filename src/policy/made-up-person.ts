// Whom a test call is told it is to (docs/decisions/0461-what-a-call-is-told.md): somebody made up, so that every detail a
// kind picks can be heard said and none is a client's.

import type { Theirs } from "./call-told.ts";

export const MADE_UP: Omit<Theirs, "first_name" | "full_name"> = {
  language: "English",
  lead_or_client: "a client",
  area: "Sector 200, Gurgaon",
  area_served: "yes",
  address: "Flat 0, Example House, Sector 200, Gurgaon",
  visit_day: "tomorrow",
  visit_time: "the technician arrives 11 am–12 noon",
  technician_first_name: "Example",
  fit_date: "three weeks ago",
  patch_range: "one of ours",
  service_due: "next week",
  hair_profile: "hair loss stage IV; colour 1B; held on by tape",
  amount_due: "nothing",
  last_payment: "three weeks ago, for their first fit",
  bought: "a first fit",
  staff_notes: [{ on: "last week", by: "staff", text: "Prefers mornings" }],
  chats: [{ on: "yesterday", by: "client", text: "Can you come a bit earlier?" }],
};
