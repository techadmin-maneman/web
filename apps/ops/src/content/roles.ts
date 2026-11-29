// Settings › Team › Roles, and each person's roles on Staff: the areas a role reaches, its levels, and what a person's
// roles let them see.

import { changed, FAILED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { shell } from "./shell.ts";

const ERRORS = { offline: OFFLINE, unconfirmed: UNCONFIRMED, unknown: FAILED };

/** "City manager · Gurgaon", "Supply chain · National" */
const held = (role: string, place: string) => `${role} · ${place}`;

export const roles = {
  title: "Roles",
  /** Until the switch, beneath the page's title. */
  notYet: "Roles take over when access switches to them. Until then, Staff’s grants decide.",
  columns: { role: "Role", kind: "Kind", holders: "Held by" },
  builtIn: "Built in",
  custom: "Your own",
  holders: (count: number) => (count === 1 ? "1 person" : `${String(count)} people`),
  nobody: "Nobody",
  find: "Find a role",
  open: (name: string) => `Open ${name}`,
  areas: {
    dispatch: "Dispatch and field",
    supply_chain: "Supply chain",
    clients_care: "Clients and Care",
    money: "Money",
    growth: "Growth",
    reports: "Reports",
    settings_business: "Settings · Business",
    settings_scheduling: "Settings · Scheduling",
    settings_visits: "Settings · Visits",
    settings_prices: "Settings · Prices",
    settings_growth: "Settings · Growth",
    settings_care: "Settings · Care",
    settings_inventory: "Settings · Inventory",
    settings_team: "Settings · Team",
    settings_system: "Settings · System",
  },
  levels: { none: "None", view: "View", act: "Act", manage: "Manage" },
  /** A built-in role's drawer: its levels, read-only. */
  fixed: "Built-in roles change only with a release. Copy one to make your own.",
  copy: "Copy as your own",
  copyName: (name: string) => `${name} (copy)`,
  add: "Add a role",
  addTitle: "Add a role",
  changeTitle: "Change role",
  name: "Name",
  level: (area: string) => `${area} level`,
  save: "Save",
  saved: "Saved.",
  deleted: "Deleted.",
  deleting: {
    open: "Delete",
    label: (name: string) => `Delete ${name}`,
    warning: (name: string) => `Delete ${name}?`,
    confirm: "Delete",
    sending: "Deleting…",
  },
  /** Deleting one people hold, naming them. */
  heldWarning: (name: string, people: string) => `Delete ${name}? ${people} will lose it.`,
  errors: {
    name: "Give it a name of 2 to 40 characters.",
    code_exists: "A role has that name.",
    not_found: changed("This role is gone."),
    in_use: "Someone holds it. Try again to delete it.",
    not_permitted: "Only national Admin · Manage can change roles.",
    ...ERRORS,
  },
  /** On a person's Staff record. */
  person: {
    title: "Roles",
    none: "No roles yet.",
    /** In the Staff list's Roles column. */
    noneShort: "None",
    held,
    give: "Give a role",
    role: "Role",
    take: {
      open: "Take back",
      label: (role: string) => `Take back ${role}`,
      warning: (role: string) => `Take back ${role}?`,
      confirm: "Take back",
      sending: "Taking back…",
    },
    given: "Given.",
    taken: "Taken back.",
    errors: {
      place: "Choose where. A City manager holds a city, a Zone manager a zone, Admin all of India.",
      not_permitted: "You need Admin · Manage over that place.",
      last_admin: "Someone must keep Admin nationally. Give it to someone else first.",
      not_found: changed("No longer listed."),
      ...ERRORS,
    },
  },
  /** What a person's roles let them open, by place. */
  sight: {
    title: "What they’ll see",
    nothing: "Nothing yet.",
    entries: shell.nav,
    /** "Settings: Prices, Areas", each a whole group or one page of one. */
    settings: (names: string) => `Settings: ${names}`,
    /** A narrower place: what it opens beyond the wider ones. */
    also: (said: string) => `Also ${said}`,
    money: { view: "Sees money.", act: "Takes payments.", manage: "Manages money." },
    noMoney: "No money.",
    /** "Adds in Gurgaon: Dispatch, Clients." and, for each further place, "In NCR zone: Money." */
    adds: (place: string, said: string) => `Adds in ${place}: ${said}`,
    takes: (place: string, said: string) => `Takes away in ${place}: ${said}`,
    further: (place: string, said: string) => `In ${place}: ${said}`,
  },
} as const;
