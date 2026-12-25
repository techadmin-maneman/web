// The referral landing at /r/:code, word for word from the design
// (design/phase2/Referral and Waitlist), except where we go
// and how long each visit takes, which are the site's own (service.ts).
//
// It gives no prices, as the site gives none
// (docs/decisions/0204-the-sites-price-pipeline-removed.md). The referrer's name
// is filled in where {name} appears; without a name the page says "You have an
// invite" instead.
//
// What the invite earns is what ops set in the console, each side apart
// (docs/decisions/0107-referral-rewards-in-the-console.md), so no sentence types
// a count: each is built from the reward below. Where one side gets nothing, the
// page promises it nothing; where the reward is not known, no count is given.
// The words for unequal sides and for nothing are ADR 0107's; with both sides at 3
// they are the design's.

import type { Invite, OpenWindows, ReferralConsultation, ReferralReward } from "../lib/api.ts";
import { CLIENT_WORDS } from "@maneman/web-kit/client-words";
import { HAIR_QUESTION_WORDS } from "@maneman/web-kit/hair-questions";
import { rupees } from "@maneman/web-kit/money";
import { lengthWords } from "@maneman/web-kit/visit-length";
import { fill } from "../lib/text.ts";
import { capitalised, serviceArea, serviceWithAddOns, visitLength } from "./service.ts";
import { booking, notices, pageTitles, type Notice, type NoticeWords } from "./site.ts";

/** A one-line notice's line, as the backend records it with the consent (src/config/notices.ts). */
function lineOf(notice: Notice): NoticeWords {
  if (notice.line === undefined) throw new Error(`notice ${notice.version} has no line`);
  return notice.line;
}

/**
 * The sentences that give what an invite earns, each count a hole, so the Words page can change them
 * (docs/decisions/0126-the-words-page.md). Where a verb agrees with a count, each count has its own sentence.
 */
export const rewardWords = {
  serviceVisit: "{count} service visit",
  serviceVisits: "{count} service visits",
  /** The shorter count, once the page has said what they are. */
  visit: "{count} visit",
  visits: "{count} visits",
  /** The navy block's offer, "you" the friend who opened it and "your friend" whoever sent it. */
  offer: {
    toReferrer: "Get fitted and your friend gets {referrer} free.",
    both: "Get fitted and you both get {friend} free.",
    toFriend: "Get fitted and you get {friend} free.",
    unequal: "Get fitted and you get {friend} free. Your friend gets {referrerCount}.",
  },
  /** A partner's discount, which comes off the friend's first fit by itself. */
  discount: {
    amount: "{amount} off your first fit.",
    percent: "{percent}% off your first fit.",
    percentCapped: "{percent}% off your first fit, up to {cap}.",
  },
  /** A code we do not know, whose visits the friend does not get. */
  unknown: {
    free: "The demo is still free.",
    one: "The demo is still free; the {visits} does not apply.",
    many: "The demo is still free; the {visits} do not apply.",
  },
  /** Beneath the form: who is told of the fit, then when the friend's visits land. */
  told: {
    named: "{name} is told when you are fitted.",
    unnamed: "Whoever invited you is told when you are fitted.",
    landsOne: "{told} That is when the {visits} lands.",
    landsMany: "{told} That is when the {visits} land.",
  },
  /** /book's line for the invite this browser remembers, above the consultation form's button. */
  remembered: "You have an invite. {told}",
  /** The booked confirmation's line of the friend's visits. */
  credits: { one: "The {visits} lands when you are fitted.", many: "The {visits} land when you are fitted." },
  /** C4's "Code expired" frame's line. */
  expired: {
    free: "More than 12\u00a0months old. The demo is still free.",
    one: "More than 12\u00a0months old. The demo is still free; the {visits} does not apply.",
    many: "More than 12\u00a0months old. The demo is still free; the {visits} do not apply.",
  },
};

/** "1 service visit", "3 service visits". */
function serviceVisits(count: number): string {
  return fill(count === 1 ? rewardWords.serviceVisit : rewardWords.serviceVisits, { count: String(count) });
}

/** "1 visit", "3 visits". */
function visits(count: number): string {
  return fill(count === 1 ? rewardWords.visit : rewardWords.visits, { count: String(count) });
}

/** The friend's visits, or none where the reward is not known. */
const friendVisits = (reward: ReferralReward | null): number => reward?.friend_visits ?? 0;

/**
 * What an invite earns each side: the reward ops set, or a partner's own, which gives the friend its visits and the
 * partner nothing in visits (docs/decisions/0123-partner-referral-channels.md).
 */
export function inviteReward(invite: Invite | null, reward: ReferralReward | null): ReferralReward | null {
  const visits = invite?.partner === null ? null : (invite?.friend_visits ?? null);
  if (visits === null) return reward;
  return { referrer_visits: 0, friend_visits: visits, valid_days: reward?.valid_days ?? 0 };
}

/** The navy block's offer: what the invite earns each side. Null where it earns nobody anything. */
function inviteOffer(reward: ReferralReward): string | null {
  const { referrer_visits: referrer, friend_visits: friend } = reward;
  const { offer } = rewardWords;
  if (friend === 0 && referrer === 0) return null;
  if (friend === 0) return fill(offer.toReferrer, { referrer: serviceVisits(referrer) });
  const words = { friend: serviceVisits(friend), referrerCount: String(referrer) };
  if (referrer === friend) return fill(offer.both, words);
  return fill(referrer === 0 ? offer.toFriend : offer.unequal, words);
}

/**
 * A partner's discount, which comes off the friend's first fit by itself (docs/decisions/0125-partner-discount-codes.md):
 * "Rs. 2,000 off your first fit.", or "20% off your first fit, up to Rs. 5,000."
 */
function discountOffer(terms: NonNullable<Invite["discount"]>): string {
  const { discount } = rewardWords;
  if (terms.kind === "amount") return fill(discount.amount, { amount: rupees(terms.value) });
  const percent = String(terms.value);
  return terms.cap === null
    ? fill(discount.percent, { percent })
    : fill(discount.percentCapped, { percent, cap: rupees(terms.cap) });
}

/** One of three sentences by the friend's visits: none, one, or more. */
function byVisits(friend: number, sentences: { free: string; one: string; many: string }, count: string): string {
  if (friend === 0) return sentences.free;
  return fill(friend === 1 ? sentences.one : sentences.many, { visits: count });
}

/** A code we do not know, whose visits the friend does not get. */
function unknownBody(reward: ReferralReward | null): string {
  const friend = friendVisits(reward);
  return byVisits(friend, rewardWords.unknown, serviceVisits(friend));
}

/** Beneath the form: who is told of the fit, and when the friend's visits land. */
function toldWhenFitted(name: string | null, reward: ReferralReward | null): string {
  const { told: words } = rewardWords;
  const told = name === null ? words.unnamed : fill(words.named, { name });
  const friend = friendVisits(reward);
  if (friend === 0) return told;
  return fill(friend === 1 ? words.landsOne : words.landsMany, { told, visits: visits(friend) });
}

/** /book's line for the invite this browser remembers, above the consultation form's button. */
function rememberedOnBooking(reward: ReferralReward | null): string {
  return fill(rewardWords.remembered, { told: toldWhenFitted(null, reward) });
}

/** The booked confirmation's line of the friend's visits; null where they get none, or it is not known. */
function visitsLand(reward: ReferralReward | null): string | null {
  const friend = friendVisits(reward);
  if (friend === 0) return null;
  return fill(friend === 1 ? rewardWords.credits.one : rewardWords.credits.many, { visits: serviceVisits(friend) });
}

/** C4's "Code expired" frame's line. */
function expiredBody(reward: ReferralReward | null): string {
  const friend = friendVisits(reward);
  return byVisits(friend, rewardWords.expired, visits(friend));
}

export const referral = {
  /** The navy block at the top, before the pincode is known. */
  arrival: {
    invited: "{name} sent you this",
    partner: "Recommended by {partner}",
    unnamed: "You have an invite",
    /** The card beside the invite: the referrer's own before and after, or ours. */
    card: {
      personal: "{name}’s before and after with Mane Man",
      house: "A Mane Man before and after",
    },
    title: "A hair patch, fitted at home. The demo is free.",
    offer: inviteOffer,
    discount: discountOffer,
    /**
     * A code we do not know: a typo, a revoked code, or one more than 12 months
     * old. The API does not say which, so the page
     * says only what is true of all three, under /book's heading.
     */
    unknown: {
      title: booking.title,
      notice: "We don’t recognise this invite",
      body: unknownBody,
    },
  },
  howItWorks: {
    title: "How it works",
    // The lengths are the site's own (service.ts). The three steps are the home page's own, by name.
    steps: [
      {
        n: "1",
        title: "Demo at home",
        lead: `${capitalised(visitLength.consultation)}. Completely confidential.`,
        body: "We map your scalp, match your exact hair texture and tone, and let you feel the hair in person. Zero obligation, zero cost.",
      },
      {
        n: "2",
        title: "The first fit",
        lead: `${capitalised(visitLength.firstFit)}. Real-time transformation. Be the Main Man, again!`,
        body: "Crafted, cut, blended and styled right in your living room. Look in the mirror and walk out with seamless, natural-looking hair.",
      },
      {
        n: "3",
        title: "Regular service visits",
        lead: "No trips to the salon. We come to you.",
        body: "A tune-up every month, or every two weeks on Celebrity, to keep you looking sharp.",
      },
    ],
  },
  /** The same, beside a service of their own patch. */
  howServiceWorks: {
    title: "How it works",
    steps: [
      { n: "1", title: "Lift and clean", body: "We lift your hair patch, and clean the base and your scalp." },
      { n: "2", title: "Bond it again", body: "Fixed for the month ahead." },
      { n: "3", title: "Refresh the cut", body: "Blended with your own hair." },
    ],
  },
  /** The pincode check, which decides whether the page books or takes a number (C1, C2, C3). */
  pincode: {
    title: "Do we come to you?",
    label: "Pincode or area",
    placeholder: "122018 or Sohna Road",
    /** The neighbourhoods a typed name matches, beneath the box. */
    places: "Areas we cover",
    /** "3 areas", read out as the list changes. */
    found: (count: number) => (count === 1 ? "1 area" : `${String(count)} areas`),
    /** Check pressed on a name too short to search. */
    pickArea: "Keep typing, or enter your pincode.",
    /** Check pressed on a name no served area matches. */
    noArea: "No match. Try your pincode.",
    check: "Check",
    checking: "Checking…",
    empty: "Enter your pincode.",
    invalid: "That isn’t a 6-digit Indian pincode.",
    failed: "We couldn’t check that right now. Try again.",
    // A pincode typed wrong could only be put right by reloading the page.
    change: "Change",
    changeLabel: "Change the pincode",
  },
  /** The consultation form, shown when the pincode is served. */
  consultation: {
    served: "We come to {area}",
    /** The form's heading on the invite, which follows what it books. */
    title: "Book a free demo",
    titleOneVisit: "Book a demo and fit",
    /** On the invite only: the site's own page says it in its introduction. */
    body: `${capitalised(visitLength.consultation)}, and free. Or have your fit in the same visit.`,
    forPincode: "For {pincode}",
    date: "Pick a date",
    window: "Time",
    /** The windows by name, each above its starts. */
    windows: [
      { id: "morning", label: "Morning" },
      { id: "afternoon", label: "Afternoon" },
      { id: "evening", label: "Evening" },
    ] satisfies readonly { id: ReferralConsultation["window"]; label: string }[],
    /** Under a part of the day with no start left, and read after a start that is taken. */
    fullyBooked: "Fully booked",
    taken: "taken",
    // A fortnight with no start open.
    noneOpen: "Fully booked for the next two weeks.",
    noneOpenAction: "Message us on WhatsApp for the next opening",
    noneOpenOr: ", or ",
    noneOpenCall: "call us",
    noneOpenEnd: ".",
    /** What to book, the consultation alone or the consultation and fit in one visit. */
    plan: {
      legend: "What to book",
      options: [
        { id: "consultation", label: `Demo · ${visitLength.consultation}` },
        // No length: ops set the one visit's in Settings (docs/decisions/0346-the-sites-visit-lengths.md, decision 4).
        { id: "one_visit", label: "Demo and fit" },
        // On /book alone: an invite's page is the invite's offer, which a service of their own patch earns nothing from.
        { id: "own_patch", label: "Service my own hair patch" },
      ] satisfies readonly { id: OpenWindows["plan"]; label: string }[],
      // The first fit's three hours do not fit in the evening's half-slots, so the one visit starts earlier. A laptop
      // says so before how it is paid; a phone says only how it is paid.
      note: "Starts in the morning or the afternoon. Choose your hair patch and have it fitted there and then.",
      /** How the one visit is paid: through a Razorpay link once fitted (ADR 0257), in words ADR 0269 settles. */
      oneVisitNote: "Paid through a Razorpay link once you’re fitted. Decide against it and you pay nothing.",
      /** The same, where the client approves and pays for the fit in the app before it starts (ADR 0358). */
      oneVisitInAppNote: "Pay in the app before your fit. Decide against it and pay nothing.",
      /** A service of their own patch (docs/decisions/0406-service-your-own-patch.md), then its price the day chosen. */
      ownPatchNote: `${capitalised(visitLength.service)} at home.`,
      /** The same with add-ons ticked onto it (docs/decisions/0431-add-ons.md), as much longer as they take. */
      ownPatchNoteWithAddOns: (addedMinutes: number) => `${capitalised(serviceWithAddOns(addedMinutes))} at home.`,
      /** An add-on, ticked onto the service, its price beside: "Dye · 30 minutes more". */
      addOn: (name: string, minutes: number) => `${name} · ${lengthWords(minutes)} more`,
      ownPatchPrice: (price: string) => `${price}, paid online when you book.`,
      /** Back from Razorpay without paying, their own time held. */
      ownPatchLink: "Your payment link is on WhatsApp. Pick another time only to change it.",
    },
    /**
     * A discount code for the consultation and fit in one visit, on /book only
     * (docs/decisions/0108-discount-codes.md). A code that does not apply is told only that.
     */
    code: {
      label: "Discount code (optional)",
      hint: "It comes off the price of your hair patch when you pay.",
    },
    consent: lineOf(notices.consultation),
    submit: "Book the demo",
    submitOneVisit: "Book the demo and fit",
    /** As the client app's own Pay says it. */
    submitOwnPatch: (price: string) => `Pay ${price}`,
    // Once the WhatsApp code is on its way, the button confirms it and books.
    confirm: "Confirm and book",
    sending: "Booking…",
    told: toldWhenFitted,
  },
  /**
   * The site takes the full address before a consultation is booked (ADR 0081), so the fields are the client app's own (apps/app/src/content.ts, `profile.form`).
   */
  address: {
    legend: "Your address",
    /** The building search, as the client app words it: the technician finds the door by the building's pin. */
    building: {
      label: "Search for your building or society",
      unavailable: "Search isn’t available right now. Type your address below instead.",
      foundOne: "1 building found",
      foundMany: "{count} buildings found",
      // Google asks for their name against suggestions shown without a map.
      attribution: "Google Maps",
    },
    labels: {
      flat: "Flat or house number",
      floor: "Floor (optional)",
      tower: "Tower or block (optional)",
      line1: CLIENT_WORDS.addressLine,
      line2: "Street (optional)",
      landmark: "Landmark (optional)",
      locality: "Sector or area",
      city: "City",
      accessNotes: "Access notes (optional)",
    },
    errors: {
      flat: "Enter the flat or house number.",
      line1: "Enter the building, society or street.",
      locality: "Enter the sector or area.",
      city: "Enter the city.",
    },
    more: "Add floor, tower or landmark",
    pincode: "Pincode",
    accessHint: CLIENT_WORDS.accessHint,
  },
  /** The waitlist form, shown when the pincode is not served. */
  waitlist: {
    title: "We’re not in {area} yet",
    titleUnknown: "We’re not there yet",
    body: `${serviceArea} only, for now.`,
    leave: "Leave us your number",
    forPincode: "For {pincode}{area}",
    contactConsent: lineOf(notices.waitlist),
    required: "Required",
    launchAlert: lineOf(notices.launchAlert),
    optional: "Optional",
    submit: "Add me to the list",
    sending: "Adding…",
    // Who is told, as the consultation form says it.
    holds: "{name}’s invite stays valid for 12\u00a0months after we launch there. {name} is told when you are fitted.",
    holdsUnnamed:
      "The invite stays valid for 12\u00a0months after we launch there. Whoever invited you is told when you are fitted.",
  },
  /**
   * /book's line for the invite this browser remembers, before the form sends it with the booking, so the friend
   * knows who is told of the fit and may go on without it.
   */
  remembered: {
    consultation: rememberedOnBooking,
    waitlist:
      "You have an invite. It stays valid for 12\u00a0months after we launch there. Whoever invited you is told when you are fitted.",
    bookWithout: "Book without the invite",
    joinWithout: "Join without the invite",
  },
  /** Shared between the two forms. */
  form: {
    name: "Name",
    nameError: CLIENT_WORDS.nameError,
    nameLetters: CLIENT_WORDS.nameLetters,
    mobile: "Mobile",
    mobileError: "Enter a valid 10-digit mobile number.",
    consentError: "We need this to contact you.",
    /** Beneath the waitlist's agreement: what binds the visitor, and to read it. */
    legal: { before: "Our ", terms: "Terms", between: " and ", privacy: "Privacy Policy", after: " apply." },
    /** The box every form that books asks the visitor to tick, the terms and the privacy policy each a link. */
    agree: {
      before: "I agree to the ",
      terms: "Terms and Conditions",
      between: " and the ",
      privacy: "Privacy Policy",
      after: ".",
    },
    agreeError: "Agree to the Terms and the Privacy Policy to book.",
    // By the button once three or more fields are marked.
    marked: "Check the {count} fields marked above.",
  },
  /**
   * What a booking answers: the day and window booked, what the visit asks of the client, and the calendar. The
   * details go to the number on WhatsApp too, and the app shows them once its owner is signed in. A number we know
   * that had nothing booked is answered with the `known` lines below instead.
   */
  booked: {
    label: "Booked",
    when: "{day}, {hours}",
    body: "Your technician arrives in those hours. Details are on WhatsApp at +91 {mobile}.",
    ready: {
      consultation: `${capitalised(visitLength.consultation)} at home, and free. Fitted the same day if your hair patch is in the technician’s kit.`,
      oneVisit: "Demo and fit at home. Paid through a Razorpay link once you’re fitted.",
      oneVisitInApp: "Demo and fit at home. Pay in the app before your fit.",
    },
    calendar: {
      label: "Add to your calendar",
      google: "Google Calendar",
      file: "Apple or Outlook",
      fileName: "mane-man-visit.ics",
      title: { consultation: "Mane Man demo", oneVisit: "Mane Man demo and fit" },
      details: "Arriving {hours}. {ready}",
    },
    credits: visitsLand,
    // The discount code given with the one visit, as it stands on the booking, or not, when another
    // booking took its last use a moment before. What it takes off is before GST.
    code: {
      applied: "Code {code}: {off}, applied when you pay.",
      notApplied: "We couldn’t apply code {code}. Your booking stands without it.",
      amountOff: "{amount} off",
      percentOff: "{percent}% off",
      percentOffCapped: "{percent}% off, up to {cap}",
    },
    appHint: "See it in the app too: sign in with this number.",
    app: "Open the app",
    back: "Back to the site",
  },
  /** What a booking asks before its visit, in the client app's own words: the confirmation's line, their page, the thanks. */
  questions: {
    ...HAIR_QUESTION_WORDS,
    /** Beneath a question Send was pressed without an answer to. */
    missed: { stage: "Choose one, or Not sure.", remedies: "Choose any, or None." },
    thanks: "Thank you. Your technician will have your answers.",
  },
  /**
   * A number we know that the form booked nothing for, and why, which WhatsApp tells its owner too. A consultation
   * still to come is restated by its day and hours, as a booking is; its title here stands in only without them.
   */
  known: {
    consultation_exists: {
      label: "Already booked",
      title: "Your demo is booked",
      body: "That’s your demo. We haven’t booked another.",
    },
    /** The same, of a service of their own patch, which the form asked for. */
    service_exists: {
      label: "Already booked",
      title: "Your service visit is booked",
      body: "That’s your service visit. We haven’t booked another.",
    },
    book_in_app: {
      label: "Welcome back",
      title: "Book in the app",
      body: "This number has a Mane Man account, so its visits are booked in the app.",
    },
    address_not_served: {
      label: "Nothing booked",
      title: "We don’t come to your address yet",
      body: "That’s the address on your account. Moved? Message us on WhatsApp or call us.",
    },
    whatsapp: "Message us on WhatsApp",
    call: "Call us",
  },
  /**
   * C4's "Code expired" frame. The invite has lapsed for this friend only, which the API can tell once they have
   * given their number, so the frame shows with the booking's answer rather than before it (ADR 0025).
   */
  expired: {
    label: "Code expired",
    title: "This invite has expired",
    body: expiredBody,
  },
  /**
   * C4's frame again, for a consultation nobody could book outright: self-serve
   * booking is off, so ops fix the hour on WhatsApp
   * (docs/decisions/0060-an-invited-friend-reaches-ops-and-the-crm.md).
   */
  requested: {
    label: "Request received",
    title: "We’ll message you",
    body: "On WhatsApp, at +91 {mobile}, to fix the time.",
  },
  listed: {
    label: "On the list",
    title: "You are on the {area} list",
    titleUnknown: "You are on the list",
    /** Only to someone who asked to be told: nobody else is messaged when we come (src/domain/booking/waitlist.ts). */
    alerted: "We’ll message you on WhatsApp when we start coming to {pincode}.",
    creditsFrom: "{name}’s invite holds for 12\u00a0months from when we start coming to {pincode}.",
    credits: "The invite holds for 12\u00a0months from when we start coming to {pincode}.",
    tryOn: "See your new look",
    back: "Back to the site",
  },
  errors: {
    rateLimited: "That’s too many tries for today.",
    /** Beside the rate limit: a visit is still booked with us, on WhatsApp or by a call. */
    reachUsChat: "Message us on WhatsApp",
    reachUsOr: " or ",
    reachUsCall: "call us",
    reachUsAfter: ", and we’ll book you in.",
    // The visitor's connection, not our side.
    network: "We couldn’t reach Mane Man. Check your connection and try again.",
    turnstile: "We couldn’t confirm you’re a person. Try again.",
    taken: "That time isn’t available. Pick another.",
    notBookable: "That day’s no longer open. Pick another.",
    other: CLIENT_WORDS.failed,
    // The discount code given does not apply, whatever the reason.
    codeNotApplicable: "That discount code doesn’t apply. Check it, or leave it out.",
    // The one visit was asked for while no hair system is offered in the console.
    noProduct: "Demo and fit in one visit isn’t open to book yet. Book the demo instead.",
    // The WhatsApp code was entered more than 30 minutes before the booking was sent.
    notProved: "Your WhatsApp code has expired. Book again for a new one.",
    /** The same, where the button pays. */
    notProvedToPay: "Your WhatsApp code has expired. Press Pay for a new one.",
  },
  /**
   * What a shared invite's preview says, which the mm-site Worker writes into the page. Only a
   * valid invite promises the friend's visits, and only where there are any: any other books without them.
   */
  preview: {
    title: "{name} sent you a Mane Man invite",
    titleUnnamed: "You have a Mane Man invite",
    titlePartner: "Mane Man, recommended by {partner}",
    description: `Home-fitted hair patches across ${serviceArea}. {visits} free when you’re fitted.`,
    descriptionWithout: `Home-fitted hair patches across ${serviceArea}.`,
  },
};

/** The title a shared invite carries: a partner's names the partner. */
export function inviteTitle(name: string | null, partner: string | null = null): string {
  if (partner !== null) return fill(referral.preview.titlePartner, { partner });
  return name === null ? referral.preview.titleUnnamed : fill(referral.preview.title, { name });
}

/** The browser tab's title: the invite's own, or /book's for a code we do not know, which the page is headed as. */
export function invitePageTitle(invite: Invite | null): string {
  if (invite?.state === "unknown") return pageTitles.book;
  return inviteTitle(invite?.referrer_first_name ?? null, invite?.partner ?? null);
}

/**
 * The preview's description: the friend's visits only for an invite that carries them, never for one we could not
 * read, and never a count the reward does not give or that is not known.
 */
export function inviteDescription(invite: Invite | null, reward: ReferralReward | null): string {
  const friend = friendVisits(inviteReward(invite, reward));
  if (invite?.state !== "valid" || friend === 0) return referral.preview.descriptionWithout;
  return fill(referral.preview.description, { visits: serviceVisits(friend) });
}
