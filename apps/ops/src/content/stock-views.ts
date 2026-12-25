import { keptWhole } from "@maneman/web-kit/kept-whole";
// The Stock page's list of what expires soon (docs/decisions/0159-stock-views-and-expiry.md), loaded when shown.

export const stockViews = {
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
