import { keptWhole } from "@maneman/web-kit/kept-whole";
// The Funnel page's words (docs/decisions/0288-attribution-and-conversions.md). No design draws it; every word here is
// ours.

/** The Zoho Analytics dashboards, built on the nightly reporting copy, each opened in a tab of its own. */
const DASHBOARDS = "https://analytics.zoho.in/workspace/568020000000002006/view/";

export const funnel = {
  title: "Funnel",
  period: "Period",
  periods: { week: "Week", month: "Month" },
  starting: "Week or month of",
  /** The week chosen, on its pill: "Week of 16 Nov". */
  weekOf: (day: string) => keptWhole(`Week of ${day}`),
  by: "Channel by",
  bys: { first: "How the client found us", last: "Their last touch" },
  channel: "Channel",
  allChannels: "All channels",
  /** Beside the title: the days counted, one day said once. */
  counted: (from: string, to: string) => (from === to ? from : `${from} to ${to}`),
  steps: {
    title: "From try-on to fit",
    tryons: "Try-ons",
    leads: "New clients",
    booked: "Booked a consultation",
    consulted: "Had a consultation",
    fitted: "First fits paid",
  },
  channels: {
    title: "By channel",
    columns: [
      "Channel",
      "Spend",
      "New clients",
      "Per client",
      "Booked",
      "Consulted",
      "Per consultation",
      "First fits",
      "Per fit",
      "Fit revenue",
      "Total revenue",
      "Return",
    ] as const,
    total: "All channels",
    none: "Nothing in this period.",
    /** Beneath a count, where its own column has no room: "Rs. 4,767 each". */
    each: (amount: string) => keptWhole(`${amount} each`),
    /** Beneath the consultations done: "of 40 booked". */
    ofBooked: (booked: string) => keptWhole(`of ${booked} booked`),
    /** Beneath the fit revenue: "Rs. 1,03,000 in all". */
    inAll: (amount: string) => keptWhole(`${amount} in all`),
    /** Beneath the spend: "6.3× back". */
    back: (times: string) => keptWhole(`${times} back`),
  },
  /** Revenue for each rupee spent: "2.4×". */
  roas: (revenue: number, spend: number) => keptWhole(`${(revenue / spend).toFixed(1)}×`),
  /** Beside the steps, as the redesign draws them: the period's spend and what its first fits brought back. */
  figures: {
    spend: "Spend",
    /** Beneath the spend: "Rs. 31,000 a first fit". */
    perFit: (amount: string) => keptWhole(`${amount} a first fit`),
    roas: "Return on spend",
    roasOf: "Fit revenue over spend",
    fitRevenue: "Fit revenue",
    fitRevenueOf: "First fits, before GST",
    revenue: "Total revenue",
    revenueOf: "Every payment, before GST",
  },
  /** Each channel's steps from lead to fitted (docs/decisions/0324-the-weekly-dashboard.md). */
  toFitted: {
    title: "To fitted",
    columns: [
      "Channel",
      "Fitted",
      "Close rate",
      "No-show rate",
      "First reply",
      "New clients fitted",
      "Per client fitted",
      "Tier mix",
      "Lost because",
    ] as const,
    /** "62%": a part of its whole; nothing where the whole is none. */
    share: (part: number, whole: number) =>
      keptWhole(whole === 0 ? "" : `${String(Math.round((part / whole) * 100))}%`),
    /** Beneath the close rate: "12% missed". */
    missed: (share: string) => keptWhole(`${share} missed`),
    /** "standard 3 · premium 1"; "The price 2 · Not ready 1" */
    counts: (each: readonly { readonly name: string; readonly clients: number }[]) =>
      keptWhole(each.map((one) => `${one.name} ${String(one.clients)}`).join(" · ")),
    none: "Nothing in this period.",
  },
  /** The period's two tables as a file. */
  csv: {
    download: "Download CSV",
    /** "funnel-week-2026-11-23.csv" */
    fileName: (period: string, from: string) => `funnel-${period}-${from}.csv`,
    columns: [
      "Channel",
      "Spend (Rs.)",
      "Enquiries",
      "Qualified (consultation booked)",
      "Attended",
      "Fitted",
      "Cost per enquiry (Rs.)",
      "Cost per attended (Rs.)",
      "Close rate",
      "New clients fitted",
      "Cost per new client fitted (Rs.)",
      "Tier mix",
      "First reply (min, Care hours)",
      "No-shows",
      "No-show rate",
      "Lost because",
      "First fits paid",
      "Fit revenue (Rs.)",
      "Total revenue (Rs.)",
    ] as const,
  },
  cohorts: {
    title: "Revenue after the first fit",
    columns: ["Channel", "Clients fitted", "30 days", "90 days", "180 days"] as const,
    /** A span not yet over for every client in the cohort. */
    soFar: (amount: string) => keptWhole(`${amount} so far`),
    none: "No first fits in this period.",
  },
  /** Why the leads lost in the period were lost (docs/decisions/0413-leads-for-growth.md). */
  lost: {
    title: "Why leads were lost",
    columns: ["Why", "Leads", "By source", "By city"] as const,
    /** "Meta Ads 4 · Google Ads 2" */
    counts: (each: readonly { readonly name: string; readonly leads: number }[]) =>
      keptWhole(each.map((one) => `${one.name} ${String(one.leads)}`).join(" · ")),
    noCity: "City not known",
    none: "No leads lost in this period.",
  },
  heard: {
    title: "What clients told us",
    told: "They said",
    notAsked: "Not asked",
    none: "No consultations done in this period.",
  },
  dashboards: {
    title: "Dashboards",
    note: "In Zoho Analytics, updated nightly.",
    links: [
      { name: "Growth", href: `${DASHBOARDS}568020000000043225` },
      { name: "Daily flash", href: `${DASHBOARDS}568020000000037490` },
      { name: "City scorecard", href: `${DASHBOARDS}568020000000037658` },
    ],
  },
};
