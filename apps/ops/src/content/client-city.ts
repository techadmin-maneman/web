// The city a person is in, as staff set it, and what the list of clients is narrowed by beneath its views
// (docs/decisions/0413-leads-for-growth.md).

import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";

export const clientCity = {
  label: "City",
  find: "Find a city",
  none: "No city by that name.",
  served: "We come here",
  waitlist: "Waitlist",
  /** Beneath the city: where it comes from, or that they wait for it. */
  byAddress: "From their address",
  waits: "On the waitlist",
  optedIn: "Opted in",
  noConsent: "No consent",
  /** What choosing one we do not serve does, before Save. */
  joins: (city: string, hears: boolean | null) => {
    if (hears === null) return `Joins the waitlist for ${city}.`;
    return hears
      ? `Joins the waitlist for ${city}. We’ll message them when we launch there.`
      : `Joins the waitlist for ${city}. No consent, so we won’t message them.`;
  },
  alreadyWaits: (city: string) => `Already on the waitlist for ${city}.`,
  elsewhere: "Somewhere else",
  errors: {
    city: "Pick a city.",
    not_found: changed("Not found."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};

/** A long list's filters, behind a button on a phone. */
export const listFilters = {
  open: "Filters",
  joined: "Joined",
  anyJoined: "Any join date",
  /** The button's name while any of them narrows the list. */
  on: (count: number) => `Filters, ${String(count)} on`,
};

export const clientFilters = {
  city: "City",
  allCities: "All cities",
  source: "Source",
  allSources: "All sources",
  package: "Package",
  allPackages: "All packages",
  carePerson: "Care person",
  anyone: "Anyone",
  lastVisit: "Last visit",
  anyLastVisit: "Any last visit",
  link: "Campaign link",
  anyLink: "Any link",
  lastVisits: {
    within_30: "Last 30 days",
    within_90: "31 to 90 days ago",
    over_90: "Over 90 days ago",
  },
};
