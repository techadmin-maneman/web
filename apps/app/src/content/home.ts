// Home (board B) and the tabs beneath every screen, and what a replacement involves.

import { addOnNames, visitLength } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const tabs = [
  { page: "/", label: "Home", counted: (count: number) => `Home, ${String(count)}` },
  { page: "/visits", label: "Visits", counted: (count: number) => `Visits, ${String(count)} open issues` },
  { page: "/photos", label: "Photos", counted: (count: number) => `Photos, ${String(count)}` },
  { page: "/rewards", label: "Rewards", counted: (count: number) => `Rewards, ${freeServiceVisits(count)}` },
] as const;

/**
 * The referral reward has this one name wherever the client reads it: "1 free service visit", "3 free
 * service visits".
 */
export const freeServiceVisits = (count: number): string =>
  keptWhole(count === 1 ? "1 free service visit" : `${String(count)} free service visits`);

/** Home's and Refer's tile: how many free service visits, and the day the soonest must be used by. */
export const freeVisitsTile = {
  count: freeServiceVisits,
  useBy: (when: string) => keptWhole(`Use by ${when}`),
  /** Only some of them end first: "1 to use by 2 Oct". */
  someUseBy: (visits: number, when: string) => keptWhole(`${String(visits)} to use by ${when}`),
  tonight: "tonight",
};

/** The booking sheet's words for a paid visit still being booked, which Home repeats while it waits. */
export const PAID_IN = "Your payment is in. We’re booking your visit.";

export const TOLD_WHEN_BOOKED = "We’ll message you on WhatsApp when it’s booked.";

/** The part of the day an hour falls in, as Home greets the client. */
function partOfDay(hour: number): string {
  if (hour < 12) return "Good morning";
  return hour < 17 ? "Good afternoon" : "Good evening";
}

export const home = {
  /** Home's heading, by the hour in India: "Good morning, Rohit". */
  greeting: (hour: number, firstName: string) => keptWhole(`${partOfDay(hour)}, ${firstName}`),
  /** How far off the next visit's day is, beneath it. */
  away: (days: number) => {
    if (days <= 0) return "Today";
    return days === 1 ? "Tomorrow" : `In ${String(days)} days`;
  },
  technicianFor: "Your technician for this visit",
  /** Who is coming, before the day before fixes it (ADR 0290). */
  technicianPending: "Technician confirmed the day before",
  /** Home's hair system: how far through its months it is, and when its replacement may be booked (ADR 0253). */
  hairSystem: {
    title: "Your hair patch",
    history: "History",
    month: (month: number, of: number) => keptWhole(`Month ${String(month)} of ${String(of)}`),
    age: "Hair patch age",
    booked: (date: string) => keptWhole(`Replacement booked for ${date}.`),
    bookNow: (ends: string) => keptWhole(`Ends ${ends}. Book its replacement now.`),
    bookFrom: (fitted: string, opens: string) => keptWhole(`Fitted ${fitted}. Book its replacement from ${opens}.`),
    /** Another brand's, due by the month alone. */
    dueIn: (month: string) => keptWhole(`Due to be replaced in ${month}.`),
    wasDueIn: (month: string) => keptWhole(`Was due to be replaced in ${month}.`),
  },
  /** Home's rows beneath the hair system. */
  rows: {
    creditsMeta: (useBy: string | null) =>
      keptWhole(useBy === null ? "Applied when you book." : `${useBy}. Applied when you book.`),
    report: "Report an issue",
    reportMeta: "Lifting edges, itching, colour, billing",
    invite: "Invite a friend",
    /** Issues the client raised that are still open. */
    openIssues: (count: number) => keptWhole(count === 1 ? "1 open issue" : `${String(count)} open issues`),
    openIssuesMeta: (count: number) => (count === 1 ? "See where it stands" : "See where each stands"),
    /** Before the first fit: the four compared, and questions on WhatsApp. */
    compareMeta: "Side by side, before you choose",
    tryOn: "Try on a look",
    tryOnMeta: "See a style on your own photo",
    questions: "Questions before the visit?",
    questionsFit: "Questions about your fitting?",
  },
  /** The last visit done, beneath Home's rows. */
  lastVisit: {
    title: "Last visit",
    all: "All visits",
  },
  /** The avatar's name begins with the initials it shows, so "tap RM" reaches it by voice. */
  profile: (initials: string) => keptWhole(`${initials}, your profile`),
  reschedule: "Change",
  /**
   * A move to another day ops asked the client to confirm (docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md).
   * The card's Reschedule reads "Pick another time" beside it.
   */
  proposal: {
    ask: (when: string, technician: string | null) =>
      keptWhole(
        technician === null
          ? `We need to move this visit. Could you do ${when} instead?`
          : `We need to move this visit. Could you do ${when} with ${technician} instead?`,
      ),
    accept: (date: string) => keptWhole(`Accept ${date}`),
    pick: "Pick another time",
    gone: "That time has just gone. Pick another.",
    failed: "That didn’t go through. Try again.",
  },
  note: "Add a note",
  consultation: {
    label: "Your home demo",
    labelOneVisit: "Your demo and fit",
    free: "Free",
    /** Asked for on the site, not yet booked. */
    requested: "Requested · we confirm the time on WhatsApp",
  },
  /** Home's credit tile: "3 free service visits", and "Use by 2 Oct", or "Use by tonight" on the last day. */
  credits: freeVisitsTile,
  /** A visit ops booked that waits on the payment link they sent: held until it is paid, then booked. */
  heldBooking: {
    /** "Your first fit, Sun 22 Nov at 10 am, is held until 7 am that day." */
    line: (visit: string, when: string, until: string) => keptWhole(`Your ${visit}, ${when}, is held until ${until}.`),
    /** "7 am that day": a hold ending on its visit's own day. */
    thatDay: (clock: string) => keptWhole(`${clock} that day`),
    pay: (amount: string) => keptWhole(`Pay ${amount} to confirm`),
    /** A fit whose price is net of the advance paid. */
    payBalance: (amount: string) => keptWhole(`Pay the balance, ${amount}, to confirm`),
    newTab: "opens in a new tab",
    /** Where a held first fit cannot be read, over Try again. */
    failed: "Your first fit didn’t load.",
    /** Any other held visit that cannot be read. */
    failedVisit: "Your held visit didn’t load.",
    retrying: "Trying again",
  },
  /** A hair system made to their profile, as it comes to them (docs/decisions/0177-custom-orders-in-the-app.md). */
  customOrder: {
    awaitingPayment: "Your hair patch, made to your profile, is ready to order.",
    pay: (amount: string) => keptWhole(`Pay ${amount}`),
    newTab: "opens in a new tab",
    paid: "Paid in full. We’re placing your order.",
    ordered: (date: string | null) =>
      keptWhole(date === null ? "Your hair patch is being made." : `Your hair patch is being made, due by ${date}.`),
    arrived: "Your hair patch has arrived.",
    /** Beside it, until the visit it is fitted at is booked. */
    toBook: "We’ll message you to book your fitting.",
    /** Where one still to pay for cannot be read, over Try again. */
    failed: "Your hair patch order didn’t load.",
  },
  /**
   * Home's one prompt, and the invoice line beneath it (src/domain/clients/home-prompt.ts). Visits' record words the
   * replacement's line the same way.
   */
  prompt: {
    addAddress: "Add your address",
    addressMeta: "So your technician can find the door",
    /** "Your next service visit is due on Tue 27 Oct, in the morning." */
    nextVisit: (what: string, date: string, window: string | null) =>
      keptWhole(
        window === null
          ? `Your next ${what.toLowerCase()} is due on ${date}.`
          : `Your next ${what.toLowerCase()} is due on ${date}, in the ${window.toLowerCase()}.`,
      ),
    /** Once its due day has passed: "Your service visit was due on Thu 24 Sep." */
    wasDue: (what: string, date: string) => keptWhole(`Your ${what.toLowerCase()} was due on ${date}.`),
    /** The booking sheet, with the day and window chosen. */
    bookNext: "Book it for then",
    /** The booking sheet at the day offered, once the due day has passed: "Book it for Sat 3 Oct". */
    bookOn: (date: string) => keptWhole(`Book it for ${date}`),
    /** The booking sheet, at the replacement. */
    bookReplacement: "Book the replacement",
    involves: "See what that involves",
    invoiceReady: "Your invoice is ready",
    /** "Service visit, Tue 27 Oct". */
    invoiceFor: (what: string, date: string) => keptWhole(`${what}, ${date}`),
  },
  /** A visit not yet closed, once it has begun. */
  stages: {
    arrived: "Your technician is at the door",
    in_progress: "Today · in progress",
    done: "Done · record on its way",
    closing: "Wrapping up",
    missed: "We’ll be in touch about this visit",
  },
  next: {
    label: "Next visit",
    /** The card's line above the day, by the visit's kind. */
    labels: { first_fit: "Your first fit", replacement: "Your replacement" },
    /** "Arrives 12–12:30 pm · about 1 hour 30 minutes". */
    arrives: (when: string, minutes: number) => keptWhole(`Arrives ${when} · about ${visitLength(minutes)}`),
    /** Add-ons agreed with the visit (docs/decisions/0431-add-ons.md): "With dye and scalp treatment". */
    withAddOns: (names: readonly string[]) => keptWhole(`With ${addOnNames(names)}`),
    /** What the visit costs the client now: paid ahead, or nothing. */
    paid: "Paid",
    free: "Free",
    none: "Nothing booked yet.",
    /** Visits' button, which Home's card and Visits both show. */
    book: "Book your next visit",
    // A lead whose consultation is done.
    bookFirstFit: "Book your first fit",
    // A fitted client whose piece falls due before their next service would.
    bookReplacement: "Book your replacement",
    // The other kind of visit a fitted client may book, beside the one the app offers.
    orReplacement: "Or book a replacement",
    orService: "Or book a service visit",
    /** Beside a replacement due first, for a client holding free service visits. */
    useCredit: "Use a free service visit",
  },
  expect: {
    label: "What happens at the demo",
    /** A consultation and fit's, beneath its card. */
    labelOneVisit: "What happens at the visit",
    steps: [
      "Before photos, then your scalp is measured.",
      "Your colour and style are matched to a hair patch.",
      "Fitted the same day if the technician has it with them.",
    ],
  },
  /** A consultation and fit in one visit, on its card and beneath it: no price before it (ADR 0361). */
  oneVisit: {
    label: "Your demo and fit",
    unpriced: "You pay only if you go ahead",
    covered: (code: string) => keptWhole(`Nothing to pay: code ${code} covers it`),
    code: (code: string) => keptWhole(`Code ${code} applied`),
    paidBy: "Paid once fitted",
    expect: [
      "Your scalp measured and your colour matched.",
      "Choose your hair patch, fitted there and then.",
      "Decide before it’s fitted: go ahead and pay once fitted, or pay nothing.",
    ],
    /** Where the client approves and pays for the fit in the app before it starts (ADR 0358). */
    paidInApp: "Pay in the app before your fit",
    expectInApp: [
      "Your scalp measured and your colour matched.",
      "Choose your hair patch, fitted there and then.",
      "Pay in the app before it’s fitted, or decide against it and pay nothing.",
    ],
  },
  /** A visit nobody was home for, until ops decide what follows and the client is told. */
  missed: {
    label: "We missed you",
    /** "Imran came by on Thu 15 Oct and couldn't reach you." */
    line: (date: string, technician: string | null) =>
      keptWhole(`${technician ?? "We"} came by on ${date} and couldn’t reach you.`),
    next: "We’ll message you about what happens next.",
  },
  /** What a client accepts once before we service a patch we did not supply. */
  ownPatch: {
    title: "Your own hair patch",
    line: keptWhole("We’ll handle it with care. We can’t guarantee a hair patch we didn’t supply."),
    /** The line's own date, kept with each acceptance: a changed line takes a new one, in src/policy/own-patch.ts too. */
    wording: "2026-12-20",
    agree: "I agree",
    failed: "That didn’t go through. Try again.",
    /** A demo changed into the service at the visit: its price, agreed to with the line (ADR 0425). */
    now: (minutes: number, amount: string) =>
      keptWhole(
        `Your technician can service it now, in about ${minutes === 60 ? "an hour" : visitLength(minutes)}. ${amount} with GST. You’ll get a payment link once you agree.`,
      ),
    /** The same with nothing to pay: a free service visit they hold, or a code, covers it. */
    nowFree: (minutes: number) =>
      keptWhole(
        `Your technician can service it now, in about ${minutes === 60 ? "an hour" : visitLength(minutes)}. Nothing to pay.`,
      ),
    sent: "Service, your own hair patch. We’ve sent the link on WhatsApp too.",
    pay: (amount: string) => keptWhole(`Pay ${amount}`),
    noLink: (amount: string) => keptWhole(`To pay: ${amount}. We’ll message you to settle this.`),
    paid: (technician: string) => keptWhole(`Paid. ${technician} is servicing your hair patch.`),
    free: (technician: string) => keptWhole(`Nothing to pay. ${technician} is servicing your hair patch.`),
  },
  /**
   * An add-on the technician added at the visit under way, agreed to here as a changed demo's service is; its payment
   * takes the place of "I agree" (the add-ons ADR, cited above).
   */
  addOns: {
    now: (minutes: number, amount: string) =>
      keptWhole(
        `Your technician can add it now, about ${minutes === 60 ? "an hour" : visitLength(minutes)} more. ${amount} with GST. You’ll get a payment link once you agree.`,
      ),
    nowFree: (minutes: number) =>
      keptWhole(
        `Your technician can add it now, about ${minutes === 60 ? "an hour" : visitLength(minutes)} more. Nothing to pay.`,
      ),
    sent: "We’ve sent the link on WhatsApp too.",
    /** A yes refused because the technician changed the price meanwhile: the card now shows the new one. */
    repriced: "The price has just changed. This is what it costs now.",
    paid: "Paid.",
    free: "Agreed. Nothing to pay.",
  },
  /** A one visit the client was fitted at and has not paid for yet. */
  owed: {
    label: "To pay",
    line: (product: string, amount: string) => keptWhole(`${product} · ${amount}`),
    /** An advance's link, named by the hair system it is towards. */
    advanceFor: (product: string) => `Advance for ${product}`,
    pay: "Pay now",
    newTab: "opens in a new tab",
    /** No link to pay by: Razorpay could not make one, or online payment is off. Ops are told, and settle it. */
    onItsWay: "We’ll message you to settle this.",
  },
  /**
   * A visit paid for, or booked free, that is not booked yet (docs/decisions/0068-a-paid-hold-is-kept.md): the booking
   * sheet's own words for a booking being written.
   */
  beingBooked: {
    paid: PAID_IN,
    free: "We’re booking your visit.",
    told: TOLD_WHEN_BOOKED,
  },
  /** The consultation done and the first fit not yet booked. */
  consulted: {
    label: "Your demo",
    /** "Thu 8 Oct · Imran". */
    when: (date: string, technician: string | null) =>
      keptWhole(technician === null ? date : `${date} · ${technician}`),
    recommends: (technician: string | null, product: string) =>
      keptWhole(`${technician ?? "Your technician"} recommends ${product}.`),
  },
  /**
   * A first fit or replacement we owe the client again, free, which we call to book
   * (docs/decisions/0192-free-remakes.md).
   */
  remake: {
    label: { first_fit: "Your first fit", replacement: "Your replacement" },
    partial: "We’ll call you to set a new day.",
    recall: "We’re replacing your hair patch, at no cost. We’ll call you to set a day.",
  },
  nothing: {
    title: "Nothing booked",
    book: "Book a free demo",
    ownPatch: "Service my own hair patch",
  },
} as const;

/**
 * The page on what a replacement involves, which Home's prompt opens in place of a WhatsApp
 * message to us (docs/open-points.md, item 46; ADR 0086).
 */
export const replacement = {
  title: "What a replacement involves",
  lines: [
    "Your current hair patch comes off and a new one is fitted, at home.",
    "Cut in and styled to match.",
    "Book and pay here.",
  ],
  book: "Book the replacement",
} as const;
