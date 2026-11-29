// The HR sync's settings (docs/hr/frappe-hr-design.md, "Leave"), in the Rules table of ./ops-settings.ts: how much of
// a technician's working day their leave must cover to count as half a day in Frappe HR.

import type { OpsSetting } from "./ops-settings.ts";

/** Leave covering this many hours of a technician's working day, or more, is half a day; less only keeps bookings off. */
const HALF_DAY_LEAVE_HOURS = 4;

export const HR_RULES = [
  {
    name: "half_day_leave_hours",
    title: "Half-day leave",
    note: "Leave covering this much of a technician's working day counts as half a day in Frappe HR. Less only keeps bookings off those hours.",
    unit: "hours",
    min: 1,
    max: 8,
    keys: null,
    fallback: HALF_DAY_LEAVE_HOURS,
  },
] as const satisfies readonly OpsSetting[];
