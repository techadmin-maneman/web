import { keptWhole } from "@maneman/web-kit/kept-whole";
// The Stock page's weeks ahead and its list of what expires soon (docs/decisions/0159-stock-views-and-expiry.md), each
// loaded when shown.

export const stockViews = {
  demand: {
    /** As far ahead as Settings' look-ahead for demand: "Next 4 weeks", "Next 10 days"; null until it is read. */
    title: (days: number | null) => {
      if (days === null) return "Booked ahead";
      if (days === 7) return "Next week";
      return days % 7 === 0 ? `Next ${String(days / 7)} weeks` : `Next ${String(days)} days`;
    },
    columns: ["Item", "City", "Booked visits use", "Held there", "Status"] as const,
    find: "Find an item",
    /** "Nothing booked in the next 4 weeks uses stock." */
    none: (ahead: string) => keptWhole(`Nothing booked in the ${ahead.toLowerCase()} uses stock.`),
    noCity: "No city",
    noProfile: "No hair profile to match",
    /** "1 bottle short" */
    short: (by: string) => keptWhole(`${by} short`),
    /** The city holds what its booked visits use, and no kit is short for those allotted. */
    enough: "Enough",
    /** A kit short for its technician's visits already allotted: "Send 1 bottle to Sandeep". */
    send: (amount: string, name: string) => keptWhole(`Send ${amount} to ${name}`),
    atRisk: "Fits at risk",
    /** "Thu 24 Sep, Gurgaon: Mane Man Essential · 10 × 8 in · #1B · 20% grey · 100% density not in the city" */
    fit: (date: string, city: string, what: string) => keptWhole(`${date}, ${city}: ${what}`),
  },
  expiring: {
    title: "Expiring",
    within: (days: number) => keptWhole(`Within ${String(days)} days, soonest first`),
    none: (days: number) => keptWhole(`Nothing expires within ${String(days)} days.`),
    columns: ["Item", "Lot", "Where", "Left", "Expires"] as const,
    find: "Find an item, lot or place",
    expired: "Expired",
    value: "Value",
    /** The two things done about a lot, each button named by its lot and place: "Transfer SC-1104, North hub". */
    actions: "Actions",
    transfer: (lot: string, place: string) => keptWhole(`Transfer ${lot}, ${place}`),
    writeOff: (lot: string, place: string) => keptWhole(`Write off ${lot}, ${place}`),
  },
};
