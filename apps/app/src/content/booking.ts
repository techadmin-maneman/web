// Booking and changing a visit: the sheet's steps, a note to the technician, a dispute.

import { counted } from "@maneman/web-kit/figures";
import { lengthWords } from "@maneman/web-kit/visit-length";
import { GUARANTEE } from "@maneman/web-kit/guarantee";
import { visitAndAddOns, visitLength } from "./common.ts";
import { PAID_IN, TOLD_WHEN_BOOKED } from "./home.ts";
import { REFUND_TAKES } from "./payments.ts";
import { VISIT_PHOTOS } from "./profile.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** Booking in the app, while self-serve booking is on. */
export const booking = {
  step: (n: number, of: number) => keptWhole(`Step ${String(n)} of ${String(of)}`),
  /** How long a visit takes, as the choice of visit and the pay step say it. */
  length: visitLength,
  /**
   * With more than one service open to them, the client chooses first: every one
   * ops offer, a kind at a time, with how long it takes and what it costs
   * (docs/decisions/0085-services-ops-can-edit.md). There is no message to send for any other.
   */
  service: {
    title: "Pick a visit",
    /** A first fit's choice, which is only ever one of the hair systems ops offer. */
    titleFirstFit: "Choose your hair patch",
    free: "Free",
    /** The consultation and fit in one visit, offered beside the consultation: the line the site's form says. */
    oneVisitLine: "Pick a hair patch, fitted the same day.",
    /** A first fit's or a replacement's parts, beneath its price: "Hair patch Rs. 25,000", "Service visit Rs. 1,200". */
    hairSystemPart: (amount: string) => keptWhole(`Hair patch ${amount}`),
    serviceVisitPart: (amount: string) => keptWhole(`Service visit ${amount}`),
    continue: "Continue",
    /** Add-ons, each ticked onto the visit chosen above them, by its name: "Dye", "30 minutes more". */
    addToVisit: "Add to your visit",
    addOnMinutes: (minutes: number) => keptWhole(`${lengthWords(minutes)} more`),
  },
  /**
   * A replacement's choice of hair system (design/client-redesign, "Choose your next hair system"; ADR 0253): keep the
   * one worn or change its base, each marked by how it compares, with what the change means beneath.
   */
  tier: {
    head: "Book your replacement",
    title: "Choose your next hair patch",
    /** "Your Mane Man Active hair patch is due on 6 Dec." */
    due: (worn: string, date: string) => keptWhole(`Your ${worn} hair patch is due on ${date}.`),
    /** Once its day has passed: a replacement may still be booked. */
    wasDue: (worn: string, date: string) => keptWhole(`Your ${worn} hair patch was due on ${date}.`),
    /** Under Choose a date, until one is chosen. */
    missing: "Choose a hair patch",
    keep: "Keep it",
    upgrade: "Upgrade",
    downgrade: "Downgrade",
    change: "Switch",
    /** "Upgrade from Mane Man Active to Mane Man Natural". */
    from: (how: string, worn: string, chosen: string) => keptWhole(`${how} from ${worn} to ${chosen}`),
    serviceChanges: (was: string, wasEvery: string, now: string, nowEvery: string) =>
      keptWhole(`Service goes from ${was} ${wasEvery} to ${now} ${nowEvery}.`),
    /** The old package's hair system is stock, for any client it fits, and nobody pays for it. */
    oldBack: (worn: string) => keptWhole(`No charge for any ${worn} already ordered.`),
    carries: "Your colour and density carry over.",
    ask: "Not sure? Ask us",
    /** The WhatsApp message "Ask us" opens with. */
    asking: "I’d like help choosing my next hair patch.",
    next: "Choose a date",
  },
  /** A first fit while ops offer no hair system in the console. */
  firstFitNotYet: "First fits aren’t open to book yet.",
  /**
   * A paid visit ops book with the client on WhatsApp, and what it costs: how to pay, which differs with whether online
   * payment is on, they say there (ADR 0209, ADR 0272).
   */
  withOps: (price: string) => keptWhole(`${price}. Booked on WhatsApp.`),
  /** Request mode (design/client-redesign, "Ask for a time"): while booking with ops, the pick goes to them on WhatsApp. */
  request: {
    title: "Ask for a time",
    day: "Day",
    part: "Time of day",
    note: "Nothing is booked or paid until we confirm.",
    send: "Send request",
    /** WhatsApp opens with the request written in; it reaches ops once the client sends it there. */
    opening: "Opening WhatsApp",
  },
  /**
   * What the WhatsApp message asks for: the visit, the day and window the app offered, who, and the hair system:
   * "I’d like to book my replacement: Fri 16 Oct, morning. Arjun Mehta, Mane Man Active."
   */
  asking: (
    message: string,
    visit: { day: string | null; window: string | null; name: string; what: string | null },
  ) => {
    const when = [visit.day, visit.window].filter((part) => part !== null).join(", ");
    const who = [visit.name, visit.what].filter((part) => part !== null && part !== "").join(", ");
    return `${message}${when === "" ? "" : `: ${when}`}.${who === "" ? "" : ` ${who}.`}`;
  },
  /**
   * A client who has given no address is asked for it before any slot (ADR 0079;
   * ADR 0025, item 60), under Profile's heading, "Your address".
   */
  address: {
    /** A time was refused for want of one. */
    refused: "Add your address to book.",
    save: "Save and continue",
  },
  /** The client's address is in a pincode we do not come to, so no day is offered. */
  notServed: {
    line: (pincode: string) => keptWhole(`We don’t come to ${pincode} yet.`),
    waitlist: "Join the waitlist",
  },
  /** A fit whose hair system no stock code is made to the client's size: ops order it and book it on WhatsApp. */
  madeToOrder: {
    title: "Made to order in your size",
    /** Once ops have the ask. */
    ordering: "We’ll message you on WhatsApp to book your fitting.",
    /** Where the ask could not reach us: the client asks on WhatsApp instead. */
    ask: "Ask us on WhatsApp",
    done: "Done",
    questions: "Questions? Ask us",
    /** The WhatsApp message "Ask us" opens with: "Please order my Mane Man Essential replacement in my size." */
    asking: (visit: string | null) => `Please order my ${visit ?? "hair patch"} in my size.`,
    /** The WhatsApp message "Questions? Ask us" opens with, once ops have the ask. */
    about: (visit: string | null) => `About my ${visit ?? "hair patch"} made to order: `,
  },
  /**
   * The day and the time on it, on one screen (design/client-redesign, "Pick a time"): the earliest open time to take
   * at a tap, and the due day's, the days in a row that scrolls from today with the due day marked, then the day's
   * times under its parts.
   */
  when: {
    title: "Pick a time",
    /** A first fit's and a replacement's, as the design titles them. */
    titleDate: "Pick a date",
    titleMove: "Move your visit",
    /** Over the earliest open time, "Tue 18 Nov, 9:30 am". */
    earliest: "Earliest",
    at: (day: string, time: string) => `${day}, ${keptWhole(time)}`,
    choose: "Choose",
    /** Choose, read out with the time it picks. */
    chooseAt: (time: string) => `Choose ${time}`,
    full: "Full",
    /** Over the due day's time, and beneath that day's figure. */
    due: "Due",
    fullyBooked: "Fully booked",
    // Our words: the design marks no time; under the day's times that cost least.
    recommended: "Recommended",
    /** Read after a time struck through. */
    taken: "taken",
    /** The visit's time as the payment step states it: "Tue 18 Nov, arrives 9:30–10:00 am". */
    summary: (day: string, hours: string) => keptWhole(`${day}, arrives ${hours}`),
    /** Above Continue, once a time is picked, as a sentence: "Tue 18 Nov, arrives 9:30–10:00 am." */
    chosen: (day: string, hours: string) => keptWhole(`${day}, arrives ${hours}.`),
    // A time already inside the notice.
    within: (hours: number) => keptWhole(`Under ${counted(hours, "hour", "hours")} away, changes are charged.`),
    continue: "Continue",
    // Taken by another booking, or no longer fitting the technician's day once the drives are checked.
    gone: "That time’s gone. Pick another.",
    // The day offered being full, and the days past the first fortnight.
    offeredFull: (day: string) => keptWhole(`${day} is full. We’ve picked the next open day.`),
    offeredFullPickAnother: (day: string) => keptWhole(`${day} is full. Pick another day.`),
    /** A replacement's hair system not held in the client's size: its days open once one can be there. */
    notInStock: (date: string) => keptWhole(`Your size isn’t in stock. Earliest fitting: ${date}.`),
    later: "Later dates",
    laterFailed: "Those dates didn’t load. Try again.",
  },
  /** Each step's way back, at its head. */
  back: "Back",
  pay: {
    title: "Review",
    /** Followed by the minutes and seconds left, in bold. */
    holding: "Time held for ",
    visit: "Visit",
    when: "When",
    technician: "Technician",
    /** Who comes is never promised (docs/decisions/0111-a-technician-never-takes-two-visits-in-a-row.md). */
    assigned: "Assigned by us",
    address: "Address",
    changeAddress: "Change",
    total: "Total",
    /** Whatever is to pay, the total says GST is in it. */
    totalWithGst: "Total, including GST",
    payment: "Payment",
    /** Checkout closed with nothing paid. */
    notCompleted: "Payment not completed.",
    /** What changing the visit later costs, and when it starts to. */
    changing: "Moving or cancelling",
    now: "Now",
    theVisit: "Visit",
    freeUntil: (when: string) => keptWhole(`Free until ${when}.`),
    afterThat: " Charged after that.",
    /** A visit sold already inside its notice says what a change costs at once. */
    insideNotice: {
      /** Followed by the fee's GST split, where there is one, and a full stop. */
      lateFee: (hours: number, amount: string) =>
        keptWhole(`Under ${counted(hours, "hour", "hours")} away, it costs ${amount}`),
      payment: (hours: number, amount: string) =>
        keptWhole(`Under ${counted(hours, "hour", "hours")} away, the ${amount} isn’t refunded.`),
      credit: (hours: number) =>
        keptWhole(`Under ${counted(hours, "hour", "hours")} away, the free service visit isn’t returned.`),
    },
    // A booking ops set to cost nothing when changed late (docs/decisions/0088-every-policy-in-the-console.md).
    freeAnyTime: "Free at any time.",
    pay: (amount: string) => keptWhole(`Pay ${amount}`),
    guarantee: GUARANTEE,
    // A free consultation has no payment.
    free: "Free",
    /** The visit held with add-ons: "Service visit and dye"; each add-on's price on its own line, by its name. */
    withAddOns: (visit: string, names: readonly string[]) => keptWhole(visitAndAddOns(visit, names)),
    confirm: "Confirm visit",
    // A free service visit covers it.
    credit: {
      zero: "Free",
      used: "1 free service visit used",
      remaining: (left: number) => keptWhole(`${String(left)} remaining`),
      /** The notice the hold is sold under, which ops set: 24 hours to begin with. */
      note: (hours: number) =>
        keptWhole(`Free service visit lost if cancelled under ${counted(hours, "hour", "hours")} before.`),
    },
    /** Ticked before a new booking can be paid for or confirmed; the booking records it with each version. */
    agree: {
      before: "I agree to the ",
      terms: "Terms and Conditions",
      between: " and the ",
      privacy: "Privacy Policy",
      after: ".",
    },
    // Every visit is photographed for the client's record, which booking says and agrees to nothing more: referral
    // cards are their choice when they first share an invite.
    /**
     * Booking a visit also agrees to the photograph purposes the client has never
     * decided on, one tap away beneath Pay. With the referral card's lines (profile.referralCards), they are the
     * notice each consent is recorded under, word for word (src/config/notices.ts; booking/consents.ts).
     */
    photos: { line: VISIT_PHOTOS },
    /**
     * A discount code (docs/decisions/0108-discount-codes.md). One that does not apply is told only that, whatever
     * the reason.
     */
    code: {
      label: "Discount code",
      apply: "Apply",
      applying: "Applying…",
      errors: {
        code_not_applicable: "That code doesn’t apply to this visit.",
        rate_limited: "Too many codes tried. Try again tomorrow.",
        already_discounted: "This visit already has a code.",
        price_settled: "Payment has started. The code can’t change.",
        hold_expired: "Your time ran out. Pick a time again.",
        offline: "You’re offline. Reconnect and try again.",
        unknown: "That didn’t go through. Try again.",
      } as Readonly<Record<string, string>>,
    },
  },
  /**
   * The credit step's late-fee line, which the move sheet repeats word for word: the amount charged, and its GST split after it,
   * muted, once GST applies.
   */
  lateFee: {
    /** The notice is the one the visit is sold under, which ops set: 24 hours to begin with. */
    costs: (amount: string, hours: number) =>
      keptWhole(`Moving or cancelling inside ${counted(hours, "hour", "hours")} costs ${amount}`),
    split: (split: string) => keptWhole(` (${split})`),
    rest: ". The rest is moved or refunded.",
  },
  /** What a price is made of, as rows (booking/PriceTable.tsx). */
  priceTable: {
    label: "Price",
    hairPatch: "Hair patch",
    serviceVisit: "Service visit",
    /** "Advance paid 20 Nov", or with no day where it is not known. */
    advance: (day: string | null) => (day === null ? "Advance paid" : keptWhole(`Advance paid ${day}`)),
    code: "Discount code",
    add: "Add",
    addCode: "Add a discount code",
    removeCode: "Remove code",
    total: "Total, including GST",
    toPay: "To pay now",
  },
  // Said to a screen reader, once, a minute before the hold lapses.
  lastMinute: "One minute left to pay.",
  /** On the review, over Pay, which tries again: Checkout offers every way to pay. */
  failed: {
    title: "The payment didn’t go through.",
    line: "Any money taken comes back automatically.",
  },
  expired: {
    title: "That time has been released",
    line: "Nothing was charged.",
    pickAgain: "Pick another time",
  },
  /** The hair system the consultation recommended, beside its name in the chooser. */
  recommended: (technician: string | null) =>
    keptWhole(technician === null ? "Recommended" : `Recommended by ${technician}`),
  confirmed: {
    /** Over the day, on the navy: what was booked. */
    label: {
      consultation: "Demo booked",
      first_fit: "First fit booked",
      service: "Visit booked",
      replacement: "Replacement booked",
    },
    oneVisit: "Demo and fit booked",
    moved: "Visit moved",
    arrives: (hours: string) => keptWhole(`Arrives ${hours}`),
    technician: "Technician",
    /** Who comes is fixed and named the evening before (docs/decisions/0290-allotted-the-evening-before.md). */
    dayBefore: "Confirmed the day before",
    address: "Address",
    payment: "Payment",
    paid: (amount: string) => keptWhole(`${amount} paid, including GST`),
    credit: "Free service visit",
    carriedOver: "Carried over",
    free: "Free",
    note: (name: string | null) =>
      keptWhole(name === null ? "Add a note for your technician" : `Add a note for ${name}`),
    close: "Done",
  },
  /** While Razorpay's word and the booking are awaited. */
  confirming: {
    paid: "Confirming your payment",
    free: "Confirming your visit",
  },
  // The hold's time ran out on the phone after Razorpay had taken the payment, which keeps it.
  paidIn: PAID_IN,
  slow: {
    title: "This is taking longer than usual",
    line: TOLD_WHEN_BOOKED,
    /** For a free visit to a client who said no to WhatsApp about visits: nothing will be sent. */
    quiet: "Check Home in a minute.",
  },
  refunded: {
    title: "We couldn’t book that visit",
    line: "You’re getting a full refund.",
  },
  failedToStart: "That didn’t go through. Try again.",
  /** Whether a press booked the visit could not be read: pressing again asks anew. */
  notChecked: "We couldn’t check that. Try again.",
  /** The same with its time over, where the app goes on asking by itself. */
  checkingAgain: "Your time is over. Checking what became of it.",
  /** The times a client may hold in an hour are spent. */
  heldTooOften: "Too many tries this hour. Try again later.",
  /** Pay would charge another amount than it said, so nothing was opened: the price now stands on it. */
  priceChanged: "The price has changed.",
  creditGone: "Free service visit already used. This visit is charged.",
  close: "Close",
  /** Asked before a time held and not paid for is closed on. */
  letGo: { title: "Let this time go?", yes: "Let it go", no: "Keep it" },
} as const;

/**
 * A note on a visit to come, kept on it for the technician's card.
 */
export const note = {
  title: (technician: string | null) =>
    keptWhole(technician === null ? "Add a note for your technician" : `Add a note for ${technician}`),
  /** The sheet again, on a visit that already has the client's note. */
  yours: (technician: string | null) =>
    keptWhole(technician === null ? "Your note for your technician" : `Your note for ${technician}`),
  /** The note shown back on its visit's card. */
  shown: (text: string) => keptWhole(`Your note: “${text}”`),
  label: "Note",
  offline: "No connection.",
  save: "Save note",
  saving: "Saving…",
  withOps: "Notes for this visit go to us on WhatsApp.",
  failed: "That didn’t go through.",
  whatsapp: "Send it on WhatsApp",
};

export const dispute = {
  title: "Dispute this charge",
  label: "Why is the charge wrong?",
  send: "Send dispute",
  sending: "Sending…",
  sent: "Dispute received.",
  already: "Already disputed.",
  closed: "The time to dispute this charge has passed.",
  failed: "That didn’t go through. Try again.",
};

/**
 * Moving or cancelling a visit (docs/decisions/0046-moving-and-cancelling.md). The consequence
 * shows before the client confirms. The design writes refunds as "three to five working days"; the app says
 * 5 to 7 (ADR 0025, item 28).
 */
export const change = {
  visit: (weekday: string) => keptWhole(`${weekday}’s visit`),
  move: {
    /** "Service visit on Thu 19 Nov": what the visit is and its day, over the ways to change it. */
    title: (what: string, date: string) => keptWhole(`${what} on ${date}`),
    free: (amount: string) => keptWhole(`Free to move. Your ${amount} carries over.`),
    charged: (amount: string) => keptWhole(`You lose your ${amount} and pay for the new visit.`),
    pick: "Move to another time",
    accept: "Move and accept charge",
    // Nothing paid, and the way to the cancel sheet. A late fee's line is the credit step's (booking.lateFee).
    freeNothingPaid: "Free to move.",
    // What a move in place keeps, on its pay step.
    carriesOver: (amount: string) => keptWhole(`Your ${amount} carries over.`),
    creditCarriesOver: "Your free service visit carries over.",
    cancelInstead: "Cancel the visit",
    creditCharged: "You lose your free service visit and pay for the new one.",
  },
  cancel: {
    title: (visit: string) => keptWhole(`Cancel ${visit}`),
    refund: (amount: string, destination: string) =>
      keptWhole(`${amount} back to your ${destination} in ${REFUND_TAKES}.`),
    confirm: "Cancel visit",
    keep: "Keep it",
    lessFee: (fee: string, amount: string, destination: string) =>
      keptWhole(`Late fee ${fee}. ${amount} back to your ${destination} in ${REFUND_TAKES}.`),
    charged: (amount: string) => keptWhole(`Your ${amount} isn’t refunded.`),
    nothingPaid: "No charge.",
    accept: "Cancel and accept charge",
    creditBack: "Your free service visit comes back.",
    // The cancel sheet, inside 24 hours, for a booking a free service visit covers.
    creditUsed: (left: string | null, expiry: string) =>
      keptWhole(
        left === null
          ? "Your free service visit is used."
          : `Your free service visit is used. ${left} left, to use by ${expiry}.`,
      ),
    acceptCredit: "Cancel and use it",
    doneLine: (visit: string) => keptWhole(`${visit} is cancelled.`),
    refundPending: (amount: string) => keptWhole(`Your refund of ${amount} is on its way.`),
    moved: "This visit has moved to another day. It isn’t cancelled.",
  },
  // What came of a change that did not go through.
  termsChanged: "Cancelling is no longer free.",
  notChangeable: "This visit can no longer be changed here.",
  message: "Message us",
  failed: "That didn’t go through. Try again.",
  moveItem: (what: string) => keptWhole(`${what} · moved`),
  lateFeeItem: (what: string) => keptWhole(`Late fee · ${what.toLowerCase()}`),
  confirmMove: "Confirm move",
  destination: "payment method",
} as const;
