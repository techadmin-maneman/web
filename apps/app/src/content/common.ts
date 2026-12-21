// The client app's words every screen may use: its name and titles, WhatsApp and the site's booking page, a
// visit's windows, kinds and length, the messages it opens WhatsApp with, and the loading and failure lines.

import { lengthWords } from "@maneman/web-kit/visit-length";
import type { EnvironmentName } from "@rules/config/environments.ts";
import { indiaTimeOf } from "@maneman/web-kit/dates";
import { HAIR_QUESTION_WORDS } from "@maneman/web-kit/hair-questions";
import { WHATSAPP_NUMBER } from "@maneman/web-kit/whatsapp";
import { timeRange, UNBROKEN } from "@rules/lib/time-range.ts";
import { notYetOpenLines } from "./refer.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { named } from "@maneman/ui/words";

export const app = {
  /** Last in the browser's title, after the screen's own name: "Visits · Mane Man". */
  name: "Mane Man",
} as const;

/**
 * Each page's name in the browser's title (WCAG 2.4.2), by the route it is at (apps/app/src/route.ts).
 */
export const titles = {
  home: "Home",
  visits: "Visits",
  visit: "Visit",
  issue: "Issue",
  raise: "Report an issue",
  photos: "Photos",
  rewards: "Rewards",
  invited: "Who you invited",
  profile: "Your profile",
  payments: "Payments and invoices",
  entry: "Payment",
  address: "Address",
  privacy: "Privacy",
  account: "Account",
  alerts: "Notifications",
  hairSystem: "Your hair patch",
  hairSystems: "The four hair patches",
  questions: HAIR_QUESTION_WORDS.title,
} as const;

export const whatsapp = {
  /** The business WhatsApp number, as the public site's footer and wa.me links use it. */
  number: WHATSAPP_NUMBER,
} as const;

/** The public site's booking page, for a number with no booking yet. */
export const BOOKING_URL: Readonly<Record<EnvironmentName, string>> = {
  local: "http://127.0.0.1:4321/book",
  staging: "https://staging.maneman.in/book",
  production: "https://maneman.in/book",
};

/** The public site's full notices, a section each, which each consent's one line links to (ADR 0219). */
export const NOTICES_URL: Readonly<Record<EnvironmentName, string>> = {
  local: "http://127.0.0.1:4321/notices",
  staging: "https://staging.maneman.in/notices",
  production: "https://maneman.in/notices",
};

/** The public site's terms and privacy policy, which a booking agrees to. */
export const LEGAL_URLS: Readonly<
  Record<EnvironmentName, { readonly terms: string; readonly privacy: string; readonly offerTerms: string }>
> = {
  local: {
    terms: "http://127.0.0.1:4321/terms",
    privacy: "http://127.0.0.1:4321/privacy",
    offerTerms: "http://127.0.0.1:4321/offer-terms",
  },
  staging: {
    terms: "https://staging.maneman.in/terms",
    privacy: "https://staging.maneman.in/privacy",
    offerTerms: "https://staging.maneman.in/offer-terms",
  },
  production: {
    terms: "https://maneman.in/terms",
    privacy: "https://maneman.in/privacy",
    offerTerms: "https://maneman.in/offer-terms",
  },
};

/** The public site's try-on, for a client with no photographs yet: the look it makes comes back to Photos. */
export const TRY_ON_URL: Readonly<Record<EnvironmentName, string>> = {
  local: "http://127.0.0.1:4321/try",
  staging: "https://staging.maneman.in/try",
  production: "https://maneman.in/try",
};

/** The three windows a visit is booked in (design/phase2/Client App, the windows data). */
export const WINDOW_NAMES = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;

/** The day's parts in order, which the time step groups its starts under. */
export const BOOKING_WINDOW_ORDER = ["morning", "afternoon", "evening"] as const;

/** A window's hours on its day, as the API gives them: "12:00" to "16:00". */
interface Hours {
  readonly start: string;
  readonly end: string;
}

/** "12–4 pm", "9 am–12 noon": a window's hours as ops set them for its day. */
export const windowHours = (hours: Hours) => timeRange(hours.start, hours.end, UNBROKEN);

/**
 * "11:30 am–12 pm": when the technician arrives, from the visit's start to the end of its arrival window
 * (docs/decisions/0210-booking-by-start-time.md).
 */
export const arrivalHours = (visit: { readonly starts_at: string; readonly arrives_by: string }, spaces = UNBROKEN) =>
  timeRange(indiaTimeOf(visit.starts_at), indiaTimeOf(visit.arrives_by), spaces);

type WindowLabel = keyof typeof WINDOW_NAMES;

/** "Afternoon, 12–4 pm", as a visit's card gives its window. */
export const windowText = (label: WindowLabel, hours: Hours) =>
  keptWhole(`${WINDOW_NAMES[label]}, ${windowHours(hours)}`);

/** A visit to come, offered to the client's own calendar. */
export const calendar = {
  label: "Add to your calendar",
  google: "Google Calendar",
  file: "Apple or Outlook",
  fileName: "mane-man-visit.ics",
  title: (visit: string) => `Mane Man: ${visit}`,
  details: (hours: string, technician: string | null) =>
    technician === null ? `Arriving ${hours}.` : `Arriving ${hours}, with ${technician}.`,
};

/** Each kind of visit, as the design names it. */
export const VISIT_TYPES = {
  consultation: "Demo",
  first_fit: "First fit",
  service: "Service visit",
  replacement: "Replacement",
} as const;

// A visit of none of the four kinds.
export const OTHER_VISIT = "Visit";

// A consultation and fit in one visit, as the site and the technician's phone call it.
export const ONE_VISIT = "Demo and fit";

/** How long a visit takes, or took, word for word as the site says it: "90 minutes", "3 hours". */
export const visitLength = lengthWords;

/** A name ops typed, inside a sentence: its first capital lowered where the word goes on in small letters ("UV" kept). */
const inLine = (name: string) => (/^[A-Z][a-z]/.test(name) ? name.charAt(0).toLowerCase() + name.slice(1) : name);

/** Add-ons by name inside a sentence: "dye and scalp care". */
export const addOnNames = (names: readonly string[]) => named(names.map(inLine));

/** A visit's name, then its add-ons': "Service visit, dye and scalp care". */
export const visitAndAddOns = (visit: string, names: readonly string[]) => named([visit, ...names.map(inLine)]);

/** A price in a sentence, GST in it, as the pay step's late fee says it: "costs Rs. 1,180 including GST". */
export const withGst = (amount: string) => keptWhole(`${amount} including GST`);

/** Beneath a price that stands as a figure of its own, saying GST is in it. */
export const includingGst = "Including GST";

/** Said once on a screen of prices, in place of a word under each (docs/decisions/0361-prices-after-the-consultation.md). */
export const pricesIncludeGst = "Prices include GST.";

/** A price's GST, beneath the amount charged once GST applies: "Rs. 1,000 + Rs. 180 GST". */
export const gstSplit = (exGst: string, gst: string) => keptWhole(`${exGst} + ${gst} GST`);

/**
 * While self-serve booking is off, booking, rescheduling and notes open WhatsApp to ops with a message ready
 * (docs/prompts/phase2-backend.md, "Booking").
 */
export const messages = {
  // Beneath "Change", which moves or cancels: the message fits either.
  reschedule: (what: string, date: string) => `I’d like to change or cancel my ${what.toLowerCase()} on ${date}.`,
  note: (what: string, date: string) => `A note about my ${what.toLowerCase()} on ${date}: `,
  // A booking's opening words, which the day, the window, the client and the hair system follow (booking.asking).
  book: "I’d like to book my next visit",
  bookFirstFit: "I’d like to book my first fit",
  bookReplacement: "I’d like to book my replacement",
  bookOwnPatch: "I’d like my own hair patch serviced",
  document: (what: string, reference: string) => `Please send me the ${what.toLowerCase()} for ${reference}.`,
  // A visit's invoice that has not come in the day it should have.
  lateInvoice: (what: string, date: string) => `Please send me the invoice for my ${what.toLowerCase()} on ${date}.`,
  // A refund that has taken longer than Razorpay's working days.
  lateRefund: (what: string, date: string) => `My refund for my ${what.toLowerCase()} on ${date} hasn’t arrived.`,
  // A client moving to another city while a visit is booked.
  moveCity: "I’m moving to another city and have a visit booked.",
} as const;

export const empty = {
  photos: {
    title: "Photos",
    lines: [
      "Your photos start at your first fit",
      "Five angles at every visit. Only you and your technician see them.",
    ],
    // A way on while there is nothing to show.
    tryOn: "Try on a look",
  },
  payments: {
    title: "Payments",
    lines: ["Nothing to pay yet.", "Your demo is free."],
  },
  // A consultation and fit in one visit, booked with nothing paid.
  paymentsOneVisit: {
    title: "Payments",
    lines: ["Nothing to pay yet.", "Paid once you’re fitted."],
  },
  // The same, where the client approves and pays for the fit in the app before it starts (ADR 0358).
  paymentsOneVisitInApp: {
    title: "Payments",
    lines: ["Nothing to pay yet.", "Paid in the app before your fit."],
  },
  paymentsFitted: {
    title: "Payments",
    lines: ["No payments yet.", "Payments and invoices will appear here."],
  },
  refer: {
    title: "Refer",
    lines: notYetOpenLines,
  },
} as const;

/** The frame's head and tabs (apps/app/src/frame/Shell.tsx). */
export const shell = {
  /** The tab bar, as a screen reader names it. */
  tabsLabel: "Main",
  /** The bell, read out with how many alerts are new. */
  alerts: (unread: number) => keptWhole(unread > 0 ? `Notifications, ${String(unread)} unread` : "Notifications"),
} as const;

/** The states screen: loading, offline and error. */
export const states = {
  loading: "Loading…",
  /** On Home, which the phone keeps. */
  offline: "No connection. Showing your last update.",
  // On a page the phone does not keep.
  offlineOnly: "No connection.",
  waiting: "This page loads when you’re back online.",
  error: {
    title: "We couldn’t load your account.",
    /** Said only when the phone has kept a Home with a visit on it. */
    booked: "Your visit is still booked.",
    retry: "Try again",
    message: "Message us",
  },
} as const;

/** What a disabled action waits for, one line beneath it (docs/prompts/client-redesign.md, "Copy"). */
export const missing = {
  pickDate: "Pick a date first.",
  pickVisit: "Choose a visit first.",
  pickHairSystem: "Choose your hair patch first.",
  pickTime: "Pick a start time first.",
  agreeTerms: "Tick the box to agree to the terms first.",
  disputeWhy: "Say why the charge is wrong first.",
  noteWords: "Write your note first.",
  concernWords: "Say what your concern is first.",
  discountCode: "Type a code first.",
  codeDigits: "Enter all 6 digits.",
  signOffChecks: "Tick all three to sign off.",
  notRightWords: "Say what isn’t right first.",
  raise: (about: boolean, words: boolean) => {
    if (!about && !words) return "Choose what it’s about, and say what’s happening.";
    return about ? "Say what’s happening first." : "Choose what it’s about first.";
  },
  questions: (stage: boolean, remedies: boolean) => {
    if (stage && remedies) return "Choose your stage, and what you’ve tried.";
    return stage ? "Choose your stage first." : "Choose any remedies, or None.";
  },
  updateWords: "Write your update first.",
  reopenWords: "Say what’s happening now first.",
} as const;

export const errors = {
  load: "This page didn’t load.",
  retry: "Try again",
  message: "Message us",
} as const;

/** A new version of the app, waiting to be taken (packages/web-kit/sw-update.ts). */
export const update = {
  line: "A new version is ready.",
  action: "Update",
} as const;

/** A page that failed to draw, which React would otherwise leave blank. */
export const broken = {
  message: "This page didn’t open.",
  reload: "Reload",
  home: "Home",
} as const;
