// The Marketing page's words, as its approved drawing has them (docs/decisions/0426-the-marketing-page.md).

import { quantity } from "@maneman/web-kit/figures";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** What the people behind a count did, for more than one of them and for one. */
const STEPS = { leads: "leads", booked: "booked a demo", done: "had the demo", fits: "first fits" } as const;
const STEP_ONE: Record<keyof typeof STEPS, string> = {
  leads: "lead",
  booked: "booked a demo",
  done: "had the demo",
  fits: "first fit",
};
const count = (n: number, one: string, many: string) => keptWhole(n === 1 ? `1 ${one}` : `${quantity(n)} ${many}`);

export const marketing = {
  days: "Days",
  anyDay: "Since launch",
  /** Under the page's title: what every figure is set against. */
  against: (days: number, range: string) =>
    keptWhole(days === 1 ? `Against the day before, ${range}` : `Against the ${quantity(days)} days before, ${range}`),
  empty: "No spend and no leads in these days.",
  tiles: {
    spend: "Ad spend",
    leads: "Leads from ads",
    booked: "Demos booked",
    fits: "First fits",
    revenue: "Total revenue",
    /** Beneath a tile: the same figure in the days before. */
    before: (figure: string) => keptWhole(`${figure} before`),
  },
  brought: {
    title: "Results",
    views: "Views",
    viewNames: { cost: "Cost and return", far: "How far they got", ads: "Clicks" },
    rows: "Rows",
    levels: { open: "Channels", campaign: "Campaigns", ad: "Ads" },
    heads: { open: "Channel", campaign: "Campaign", ad: "Ad" },
    columns: "Columns",
    reset: "Reset columns",
    lastColumn: "At least one column must stay.",
    compare: (range: string) => keptWhole(`Compare with ${range}`),
    under: (range: string) => keptWhole(`Beneath each figure: ${range}`),
  },
  groups: {
    money: "Money",
    people: "People",
    each: "Cost per step",
    steps: "Share of the step before",
    ads: "The ads",
  },
  cols: {
    spend: "Spend",
    visitors: "Site visitors",
    leads: "Leads",
    cost_lead: "Cost per lead",
    booked: "Demos booked",
    cost_demo: "Cost per demo",
    done: "Demos done",
    fits: "First fits",
    cost_fit: "Cost per fit",
    revenue: "Total revenue",
    fit_revenue: "From first fits",
    service_revenue: "From services",
    back: "Revenue per rupee",
    left_number: "Left a number",
    step_booked: "Booked",
    step_done: "Had the demo",
    step_fitted: "Were fitted",
    views: "Views",
    clicks: "Clicks",
    click_rate: "Click rate",
    cost_click: "Cost per click",
  },
  perRupee: (n: number) => keptWhole(`Rs. ${n.toFixed(1)}`),
  totals: { ads: "All ads", listed: "All campaigns", all: "All channels" },
  rows: {
    unmatched: "No ad matched",
    noLink: "No campaign link",
    unsplit: "Not split by ad",
    unnamed: "Unnamed",
    link: "Campaign link",
    adSet: (name: string) => keptWhole(`Ad set: ${name}`),
  },
  byDay: {
    title: "Spend by day",
    google: "Google Ads",
    meta: "Meta Ads",
    before: (days: number) => (days === 1 ? "The day before" : keptWhole(`${quantity(days)} days before`)),
    every: "Every day",
    day: "Day",
    leads: "Leads",
    booked: "Demos booked",
    /** A bar's figure on a phone: thousands of rupees. */
    thousands: (paise: number) => keptWhole(`${(paise / 100_000).toFixed(1)}k`),
  },
  google: {
    title: "Google campaigns",
    campaign: "Campaign",
    heads: ["Shown in searches", "Missed, budget", "Missed, rank", "Clicked, then arrived"],
  },
  meta: {
    title: "Meta ads",
    ad: "Ad",
    heads: ["Times seen per person", "Past 3 seconds", "To the end", "Clicked, then arrived"],
    rating: "Meta’s rating",
    place: "Where it ran",
    placeShare: "Share of spend",
    placeHeads: ["Spend", "Click rate", "Cost per click"],
    places: { reels: "Reels", feed: "Feed", stories: "Stories", other: "Other" },
    placesStale: "As of the last read.",
    placesUnread: "Couldn’t load where Meta’s ads ran.",
  },
  heldBy: "Held back by",
  held: {
    none: "Nothing",
    budget: "Budget runs out",
    rank: "Ranks too low",
    arrive: "Few arrive",
    often: "Seen too often",
    opening: "Weak opening",
  },
  rating: {
    fine: "Average or better",
    low: {
      quality: "Quality below average",
      engagement: "Engagement below average",
      conversion: "Conversion below average",
    },
  },
  agree: {
    title: "Tracking check",
    channel: "Channel",
    heads: ["Ad clicks", "GA4 sessions", "Our site visitors", "Seen on screen"],
    state: "GA4 and ours",
    agree: "Agree",
    daysApart: (n: number) => count(n, "day apart", "days apart"),
    apart: (by: string) => keptWhole(`${by} apart`),
    notRead: "GA4 hasn’t been read yet.",
  },
  /** A source whose last read failed: when it last came in. */
  stale: (source: string, at: string) => keptWhole(`${source} last read ${at}`),
  sources: { google_ads: "Google Ads", meta_ads: "Meta Ads", ga4: "GA4" },
  people: {
    title: (n: number, step: keyof typeof STEPS, row: string) =>
      keptWhole(`${quantity(n)} ${n === 1 ? STEP_ONE[step] : STEPS[step]} from ${row}`),
    steps: STEPS,
    joinedIn: (range: string) => keptWhole(`Joined ${range}`),
    name: "Name",
    status: "Status",
    joined: "Joined",
    none: "No one here now.",
  },
};
