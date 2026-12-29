import { keptWhole } from "@maneman/web-kit/kept-whole";
// The Settings words the console needs on every page: its pages' names and its groups', which the navigation and the
// titles read, and how a role's place is said. The rest load with Settings' screens (./settings.ts).

export const settingsGroupNames = {
  business: "Business",
  scheduling: "Scheduling",
  visits: "Visits",
  prices: "Prices",
  growth: "Growth",
  care: "Care",
  calls: "Calls",
  inventory: "Inventory",
  team: "Team",
  system: "System",
};

export const settingsPageNames = {
  cities: "Cities",
  areas: "Areas",
  targets: "Targets",
  "window-times": "Day times",
  "closed-days": "Closed days",
  booking: "Booking",
  moves: "Moves and no-shows",
  field: "Field",
  reminders: "Reminders",
  "job-sheet": "Job sheet",
  packages: "Packages",
  services: "Services and fees",
  "discount-codes": "Discount codes",
  referrals: "Referrals",
  partners: "Partners",
  "try-on": "Try-on",
  leads: "Leads",
  cohorts: "Cohorts",
  marketing: "Marketing",
  words: "Words",
  "care-team": "Care team",
  "care-hours": "Care hours",
  remedies: "Remedies",
  "quick-replies": "Quick replies",
  flows: "Flows",
  "kinds-of-call": "Kinds of call",
  library: "Library",
  "call-rules": "Call rules",
  stock: "Stock",
  purchasing: "Purchasing",
  "supply-plan": "Supply plan",
  staff: "Staff",
  roles: "Roles",
  "pay-grades": "Pay grades",
  console: "Console",
  limits: "Daily limits",
  reports: "Reports",
};

/** Where a role is given: "National", "NCR zone". */
export const placePhrasing = {
  national: "National",
  zone: (name: string) => keptWhole(`${name} zone`),
};
