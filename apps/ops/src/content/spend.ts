// The Spend page's words (docs/decisions/0150-spend.md, 0288). No design draws it; every word here is ours.

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

const entryNamed = (day: string, city: string, amount: string) => keptWhole(`${day} · ${city} · ${amount}`);

export const spend = {
  title: "Spend",
  day: "Day",
  city: "City",
  national: "National",
  channel: "Channel",
  campaign: "Campaign (optional)",
  campaignNote: "Start with the city, or national",
  amount: "Amount before GST, Rs.",
  note: "Note",
  add: "Add",
  addOne: "Add spend",
  adding: "Adding…",
  none: "No spend yet.",
  columns: {
    day: "Day",
    city: "City",
    channel: "Channel",
    amount: "Amount",
    from: "From",
    note: "Note",
    by: "Added by",
  },
  from: { manual: "Typed", csv: "Ad account CSV", link: "Society activation", api: "Ad account" },
  find: "Find a campaign or note",
  remove: "Remove",
  /** "20 November 2026 · Gurgaon · Rs. 12,345" */
  entry: entryNamed,
  removeLabel: (day: string, city: string, amount: string) => `Remove: ${entryNamed(day, city, amount)}`,
  /** One taken off by its own row: "Remove 20 November 2026 · Gurgaon · Google Ads · Rs. 12,345?" */
  removing: {
    ask: (day: string, city: string, channel: string, amount: string) =>
      keptWhole(`Remove ${[day, city, channel, amount].join(" · ")}?`),
    sending: "Removing…",
  },
  /** Several chosen in the list, taken off together: "Remove 3 entries, Rs. 48,210 in all?" */
  removingSeveral: {
    sending: "Removing…",
    ask: (count: number, amount: string) =>
      keptWhole(count === 1 ? `Remove 1 entry, ${amount}?` : `Remove ${String(count)} entries, ${amount} in all?`),
    done: (count: number) => keptWhole(`${String(count)} removed.`),
    notDone: (count: number) => keptWhole(`${String(count)} not removed.`),
  },
  importOne: "Import CSV",
  import: {
    platform: "Ad account",
    platforms: { google: "Google Ads", meta: "Meta Ads" },
    file: "Report, broken down by day",
    /** "31 rows · Rs. 48,210" */
    read: (rows: number, amount: string) => keptWhole(`${String(rows)} ${rows === 1 ? "row" : "rows"} · ${amount}`),
    submit: "Import",
    /** What Import still needs, at its box. */
    missing: "Choose a file.",
    importing: "Importing…",
    /** "31 rows imported.", and "12 rows imported. 19 already in." */
    done: (rows: number, already: number) => {
      const imported = keptWhole(`${String(rows)} ${rows === 1 ? "row" : "rows"} imported.`);
      if (already === 0) return imported;
      return `${imported} ${keptWhole(`${String(already)} already in.`)}`;
    },
    header: "Google Ads needs Day, Campaign, Cost. Meta needs Day, Campaign name, Amount spent (INR).",
    empty: "No spend in this file.",
    /** "Line 12: write the day as 2026-11-20." */
    day: (line: number) => keptWhole(`Line ${String(line)}: write the day as 2026-11-20.`),
  },
  errors: {
    day: "Choose a day in the last 13 months.",
    city: "Choose a city from the list.",
    campaign: "Already in from the ad account. Use another name.",
    amount: "Type whole rupees, Rs. 1 or more.",
    rows: "Every day must be in the last 13 months.",
    invalid_request: "Check the amount and the day.",
    already_imported: "These days are already imported.",
    not_found: changed("Already taken off."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
