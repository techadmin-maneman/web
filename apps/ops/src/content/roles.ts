// Settings › Team › Roles, and each person's roles on Staff: the areas a role reaches, its levels, and what a person's
// roles let them see.

import { changed, FAILED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { shell } from "./shell.ts";

const ERRORS = { offline: OFFLINE, unconfirmed: UNCONFIRMED, unknown: FAILED };

/** "City manager · Gurgaon", "Supply chain · National" */
const held = (role: string, place: string) => `${role} · ${place}`;

/** Where a change lands: "nationally", or "in Gurgaon". */
const where = (place: string | null) => (place === null ? "nationally" : `in ${place}`);

export const roles = {
  title: "Roles",
  /** Until the switch, beneath the page's title. */
  notYet: "Roles take over when access switches to them. Until then, Staff’s grants decide.",
  columns: { role: "Role", kind: "Kind", holders: "Held by" },
  builtIn: "Built-in",
  custom: "Your own",
  /** Who holds a role: up to two by email, then how many more. */
  holders: (shown: string, more: number) => (more > 0 ? `${shown} and ${String(more)} more` : shown),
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
  /** A built-in role's drawer: its levels, read-only, and, for whoever may, how to make one of their own from it. */
  fixed: "Built-in roles change only with a release.",
  copyHint: "Copy one to make your own.",
  copy: "Copy as your own",
  copyName: (name: string) => `${name} (copy)`,
  add: "Add a role",
  addTitle: "Add a role",
  name: "Name",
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
    in_use: "Someone was given it since. Check who, then delete again.",
    not_permitted: "Only national Admin · Manage can change roles.",
    ...ERRORS,
  },
  /** On a person's Staff record. */
  person: {
    title: "Roles",
    none: "No roles yet.",
    /** In the Staff list's Roles column. */
    noneShort: "None",
    /** A phone's row: their roles beneath their grants. */
    line: (roles: string) => `Roles: ${roles}`,
    /** For an admin whose read is narrowed to their own places. */
    yourPlaces: "Shows only the roles held at your places.",
    /** The roles' read failed: the list and the record say so, rather than none. */
    failed: "Roles didn’t load.",
    retry: "Try again",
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
    errors: {
      role: changed("That role is gone."),
      place: "Choose where. A City manager holds a city, a Zone manager a zone, and Admin is National.",
      not_permitted: "You need Admin · Manage over that place.",
      last_admin: "Someone must keep Admin nationally. Give it to someone else first.",
      not_found: changed("No longer listed."),
      ...ERRORS,
    },
  },
  /** On Staff, before roles take over, and for the week after. */
  switching: {
    title: "Switch to roles",
    note: "Each person’s grants, matched to roles. Leave out any you don’t want, or give others on their record first.",
    none: "Nobody to switch.",
    /** One of the roles proposed for a person, ticked to be given at the switch. */
    give: (role: string) => `Give ${role}`,
    /** "Money: View to None", a level each area a grant reached moves to. */
    lost: (area: string, was: string, now: string) => `${area}: ${was} to ${now}`,
    /** Someone listed with no role proposed. */
    nothing: "No role. Sees nothing once roles decide.",
    /** Someone switched off: their roles are given, for when they are let in again. */
    off: "Switched off.",
    /** "Supply chain: Manage to Act in Gurgaon", "Money: View to None nationally" */
    at: (lost: string, place: string | null) => (place === null ? `${lost} nationally` : `${lost} in ${place}`),
    typed: "ROLES",
    use: {
      open: "Use roles",
      label: () => "Use roles",
      warning: () => "Use roles? Access control turns on, and anyone without a role can’t use the console.",
      confirm: "Use roles",
      sending: "Switching…",
    },
    errors: {
      last_admin: "Keep an Admin role in: someone must hold Admin nationally.",
      access_model: changed("Roles decide already."),
      invalid_request: changed("A role or a person changed."),
      not_permitted: "Only national Admin · Manage can switch.",
      ...ERRORS,
    },
    decided: {
      title: "Roles decide",
      since: (date: string) => `Since ${date}.`,
      until: (date: string) => `You can switch back until ${date}.`,
      back: {
        open: "Switch back",
        label: () => "Switch back to grants",
        warning: () => "Switch back to grants? Access control stays on.",
        confirm: "Switch back",
        sending: "Switching…",
      },
      errors: {
        window_passed: "The week to switch back has passed.",
        access_model: changed("Grants decide already."),
        not_permitted: "Only national Admin · Manage can switch.",
        ...ERRORS,
      },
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
    /** A change's money: "Money: None to Manage." */
    moneyMove: (was: string, now: string) => `Money: ${was} to ${now}.`,
    /** "Adds in Gurgaon: Dispatch, Clients." and, for each further place, "Nationally: Reports." */
    adds: (place: string | null, said: string) => `Adds ${where(place)}: ${said}`,
    takes: (place: string | null, said: string) => `Takes away ${where(place)}: ${said}`,
    further: (place: string | null, said: string) => `${place === null ? "Nationally" : `In ${place}`}: ${said}`,
  },
} as const;
