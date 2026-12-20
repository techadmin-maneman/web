// The Campaign links page's words (docs/decisions/0288-attribution-and-conversions.md, docs/tracking.md). No design
// draws it; every word here is ours.

import { quantity } from "@maneman/web-kit/figures";
import { changed, FAILED, named, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** "12 people" */
const peopleOf = (count: number) => `${quantity(count)} ${count === 1 ? "person" : "people"}`;

/** "12 visits and chats stay" */
const visitsStay = (visits: number) =>
  `${quantity(visits)} ${visits === 1 ? "visit or chat stays" : "visits and chats stay"}`;

export const campaignLinks = {
  title: "Campaign links",
  /** Beside the page's title: the links not retired. */
  live: (count: number) => keptWhole(`${quantity(count)} live`),
  newSociety: "New society activation",
  newOffer: "New offer link",
  kinds: { society: "Society", offer: "Offer" },
  society: {
    name: "Society",
    pincode: "Pincode",
    day: "Day",
    stall: "Stall fee, Rs.",
    staffHours: "Staff hours",
    staffRate: "Rate an hour, Rs.",
    collateral: "Collateral, Rs.",
    other: "Other costs, Rs.",
    otherNote: "What the other costs were",
  },
  offer: {
    name: "Name",
    source: "Where it goes",
    medium: "How",
    campaign: "Campaign",
    campaignHint: "gurgaon-diwali-offer or national-diwali-offer",
    city: "City",
    national: "National",
  },
  sources: {
    google: "Google",
    meta: "Meta (Facebook, Instagram)",
    chatgpt: "ChatGPT",
    reddit: "Reddit",
    youtube: "YouTube",
    whatsapp: "WhatsApp",
    newsletter: "Newsletter",
    partner: "Partner",
  },
  mediums: {
    cpc: "Paid search or display",
    paid_social: "Paid social",
    social: "Unpaid post",
    email: "E-mail",
    offline: "Print",
  },
  discount: "Discount on the first fit",
  noDiscount: "None",
  /** The page the link sends its visitor to, chosen as it is made. */
  landing: "Lands on",
  landingHint: "Set once.",
  landings: {
    book: "Book a demo",
    home: "Home page",
    try: "Try-on",
    range: "The range",
    essential: "Mane Man Essential",
    active: "Mane Man Active",
    natural: "Mane Man Natural",
    celebrity: "Mane Man Celebrity",
    areas: "Areas page",
  },
  /** "3 h × Rs. 1,500", what staff on the day cost, the rate as the money formatter writes it. */
  staffNote: (hours: number, rate: string) => `${String(hours)} h × ${rate}`,
  /** What Make link waits for, said beneath it. */
  missing: {
    name: "Type a name.",
    pincode: "Type the society’s six-digit pincode.",
    campaign: "Type the campaign in small letters and hyphens.",
    /** A cost typed as anything but whole digits, named by its box. */
    figures: {
      stall: "Type the stall fee in whole rupees.",
      hours: "Type staff hours as a whole number.",
      rate: "Type the rate an hour in whole rupees.",
      collateral: "Type collateral in whole rupees.",
      other: "Type other costs in whole rupees.",
    },
    staff: "Type both staff hours and the rate an hour.",
  },
  /** "PROMO20 · 20% off" */
  discountWords: (code: string, kind: "percent" | "amount", value: string) =>
    keptWhole(`${code} · ${kind === "percent" ? `${value}% off` : `${value} off`}`),
  societyDiscountNote: "Only for an address in the society’s pincode.",
  make: "Make link",
  making: "Making…",
  columns: {
    name: "Name",
    kind: "Kind",
    link: "Link",
    code: "Code",
    discount: "Discount",
    spent: "Spent",
    touches: "Visits and chats",
    people: "People",
    made: "Made",
    state: "State",
  },
  states: { live: "Live", retired: "Retired" },
  /** The table's last rows: the links' own sum, and those on none; they add up to everyone. */
  foot: {
    links: "All links",
    referrals: { label: "Referrals", note: "From clients and partners" },
    neither: { label: "Neither", note: "Organic search, WhatsApp, calls and others" },
    everyone: "Everyone",
  },
  /** The people a figure counts, in the drawer it opens. */
  people: {
    ofReferrals: (count: number) => keptWhole(`${peopleOf(count)} from referrals`),
    ofNeither: (count: number) => keptWhole(`${quantity(count)} other ${count === 1 ? "person" : "people"}`),
    name: "Name",
    stage: "Stage",
    firstTouch: "First touch",
    channel: "Channel",
    referredBy: "Referred by",
    from: "From",
    referrers: { client: "Clients", partner: "Partners" },
    referrer: { client: "Client", partner: "Partner" },
    /** "by partner Style Studio", in a phone's row. */
    by: (name: string | null, referrer: "client" | "partner") =>
      keptWhole(name === null ? "by an erased client" : `by ${referrer} ${name}`),
    erased: "Erased client",
    list: "People",
    find: "Find a person",
    none: "No one now.",
  },
  /** "12 people from Green Valley Towers": a link's people, which open the list of them. */
  peopleFrom: (count: number, name: string) => keptWhole(`${peopleOf(count)} from ${name}`),
  /** "Open Green Valley Towers": a link's name in its row opens its record. */
  open: (name: string) => keptWhole(`Open ${name}`),
  /** A link's record, in the drawer beside the list. */
  record: {
    tags: "Tags",
    /** "google · cpc · gurgaon-diwali-offer" */
    tagsOf: (source: string, medium: string, campaign: string) => keptWhole(`${source} · ${medium} · ${campaign}`),
    pincode: "Pincode",
    day: "Day",
    city: "City",
    landing: "Lands on",
    /** "Areas page, Gurgaon" */
    areasOf: (city: string) => keptWhole(`Areas page, ${city}`),
    /** "21 Sep, by growth@maneman.in" */
    madeBy: (day: string, by: string) => keptWhole(`${day}, by ${by}`),
    retiredOn: "Retired",
  },
  retiredSaid: "Link retired.",
  deletedSaid: "Link deleted.",
  /** Delete's question for a link with visits, which stay. */
  deletingWithVisits: (name: string, visits: number) =>
    keptWhole(`Delete ${name}? ${visitsStay(visits)}, without the link. This can’t be undone.`),
  /** The same for several chosen in the list, their visits told where any has some. */
  deletingSeveral: (names: readonly string[], visits: number) =>
    keptWhole(
      `Delete ${named(names)}?${visits === 0 ? "" : ` ${visitsStay(visits)}, without the ${names.length === 1 ? "link" : "links"}.`}`,
    ),
  find: "Find a link",
  none: "No campaign links yet.",
  copy: "Copy",
  /** "Copy the link for Green Valley Towers" */
  copyLabel: (name: string) => keptWhole(`Copy the link for ${name}`),
  copied: "Link copied.",
  notCopied: "Not copied. Select the link above.",
  qrSvg: "QR (SVG)",
  qrPng: "QR (PNG)",
  qrLabel: (name: string, kind: string) => keptWhole(`Save the QR code for ${name} as ${kind}`),
  qrName: (slug: string, extension: string) => keptWhole(`maneman-${slug}-qr.${extension}`),
  retiring: {
    open: "Retire",
    label: (name: string) => keptWhole(`Retire the link for ${name}`),
    warning: (name: string) => keptWhole(`Retire the link for ${name}?`),
    confirm: "Retire",
    sending: "Retiring…",
  },
  /** Several chosen in the list, retired together. */
  retiringSeveral: {
    open: "Retire",
    sending: "Retiring…",
    ask: (names: readonly string[]) => keptWhole(`Retire ${named(names)}?`),
    done: (count: number) => keptWhole(`${String(count)} retired.`),
    notDone: (count: number) => keptWhole(`${String(count)} not retired.`),
  },
  errors: {
    name: "Type a name.",
    pincode: "Type the six-digit pincode of a place we hold.",
    city: "Choose a city from the list.",
    landing: "No areas page there. Choose another page.",
    discount_code_id: changed("That discount code is switched off or not for a first fit."),
    utm_campaign: "Use small letters, digits and single hyphens.",
    amount: "One of the costs is too high.",
    invalid_request: "Check the fields marked.",
    not_found: changed("Already retired or deleted."),
    in_use: changed("In use. Retire it instead."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
