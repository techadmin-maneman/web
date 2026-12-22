// The other pages: /book, the stop page, the page not found, and each page's title and description.

import { plainSpaces } from "@maneman/web-kit/kept-whole";
import { capitalised, visitLength } from "../service.ts";
import { tryOnTeaser } from "./home.ts";

/** What /book says once the code entered no longer proves the number, said the same in both places. */
const CODE_EXPIRED = "Your WhatsApp code has expired.";

/**
 * The site's own booking page, the referral landing without its invite (docs/decisions/0051-booking-from-the-site.md).
 * The form's words are the landing's (referral.ts); these are the page's own.
 */
export const booking = {
  /** The page's heading follows what the form books, and where we do not come yet, the waitlist. */
  title: "Meet your hair again. Completely private, right at home.",
  titleOneVisit: "Book a demo and fit",
  titleOwnPatch: "Your hair patch, serviced at home.",
  /** What a phone's top bar names the flow, once a service of their own patch is what it books. */
  shortOwnPatch: "Service",
  titleWaitlist: "Not in your area yet",
  intro: [
    `In just ${visitLength.consultation}, a specialist measures, colour-matches and custom-maps your hairline at your home, completely free. And you get to see a demo of how your hairline would look with the right hair patch in place.`,
    "Love what you see? You can even get it fitted and walk out with a full head of hair the very same day.",
  ],
  /** A phone's one line under the first step's title, in place of the two above (ADR 0265). */
  introShort: `${capitalised(visitLength.consultation)} at your home, completely free.`,
  /**
   * The page's steps. The first proves the number with its code, then asks the pincode
   * (docs/decisions/0363-the-number-proved-and-the-area-first.md).
   */
  step: "Step {at} · {name}",
  steps: { you: "About you", visit: "Your visit", address: "Your address", list: "The list" },
  /** The first step's last button, once the pincode is one we serve. Its arrow keeps to the last word. */
  start: "Book your free demo\u00a0→",
  /** The first step's first button, which keeps the name and number and sends the code; and the visit's. */
  next: "Continue",
  confirmNumber: "Confirm my number",
  /** Beside the number once its code is entered. */
  confirmed: "Confirmed",
  /** Book, once the code entered no longer proves the number, and no new one could be sent: before why. */
  codeExpired: CODE_EXPIRED,
  /** Book, once the code entered no longer proves the number: a new one is on its way. */
  codeRenewed: `${CODE_EXPIRED} We’ve sent a new one.`,
  saving: "One moment…",
  /** The name and number the first step kept, and the way back to them. */
  bookingFor: "For {name}, +91 {mobile}",
  changeYou: "Change",
  changeYouLabel: "Change your name or number",
  waitlistTitle: "Join the list",
};

// ---------------------------------------------------------------------------
// Other pages
// ---------------------------------------------------------------------------

export const notFound = {
  title: "This page isn’t here.",
  body: "The address may have changed. Everything is on the home page.",
  home: "Back to the site",
};

/** Where a payment link's WhatsApp button lands once the link has closed, or was never ours. */
export const payClosed = {
  title: "This payment link has closed.",
  body: "It may already be paid. For a new link, message us on WhatsApp or call us.",
  chat: "Message us on WhatsApp",
  /** What the chat opens with, ahead of the visitor's reference. */
  greeting: "Hi, my payment link has closed. Please send me a new one.",
};

/** Where it lands when we could not look the link up just now: it may still be open. */
export const payAgain = {
  title: "We couldn’t open your payment link.",
  body: "Tap Pay now in our WhatsApp message again in a minute. If it still won’t open, message us.",
  chat: "Message us on WhatsApp",
  /** What the chat opens with, ahead of the visitor's reference. */
  greeting: "Hi, my payment link won’t open.",
};

/**
 * The page the link at the foot of a reminder or the launch alert opens. "Done" names what
 * stopped. "{whatsapp}" is the business number, as a chat link.
 */
export const stopMessages = {
  ask: {
    title: "Stop these messages",
    body: "One tap, and we stop sending them on WhatsApp.",
    button: "Stop them",
  },
  done: {
    title: "Done.",
    whatsapp_visits:
      "We’ll only message you on WhatsApp about payments and refunds, and call you about any change to a visit.",
    whatsapp_launches: "We won’t message you when we come to a new area any more.",
    again: "Changed your mind? Switch them back on in the Mane Man app, message us at {whatsapp}, or {call}.",
  },
  expired: {
    title: "This link no longer works.",
    body: "Reply STOP to any of our WhatsApp messages, message us at {whatsapp} or {call}, and we will stop them.",
  },
  /** Where a sentence names {call}: the link to call. */
  call: "call us",
  offline: "We couldn’t reach Mane Man. Check your connection and try again.",
};

export const pageTitles = {
  // Gurgaon, the one city ops serve; the next city goes here when it opens.
  home: "Hair patches, fitted at home in Gurgaon — Mane Man",
  tryOn: "Try on a hair patch with one photo — Mane Man",
  book: "Book a free home demo — Mane Man",
  privacy: "Privacy — Mane Man",
  terms: "Terms — Mane Man",
  aftercare: "Aftercare — Mane Man",
  offers: "Offer terms — Mane Man",
  notices: "Notices — Mane Man",
  notFound: "Not found — Mane Man",
  payClosed: "Payment link closed — Mane Man",
  payAgain: "Payment link — Mane Man",
  stop: "Stop messages — Mane Man",
};

/** Each page's description, for search results and shared links: plain spaces, as it leaves the page. */
export const pageDescriptions = {
  home: plainSpaces(
    "Non-surgical hair replacement in Gurgaon (Gurugram). A hair patch in 100% real human hair, fitted at your home by a trained technician. Free demo.",
  ),
  tryOn: plainSpaces(`See a hair patch on your own photo before you book. ${tryOnTeaser.body} No visit needed.`),
  book: plainSpaces(
    `A free demo at home in Gurgaon, ${visitLength.consultation} long. A technician measures, colour-matches and maps the hairline. You owe nothing if it isn’t for you.`,
  ),
  privacy: "What Mane Man keeps about you, who processes it, how long it is kept, and how to have it erased.",
  terms: "The terms of Mane Man’s hair patch service.",
  aftercare: "How to look after a Mane Man hair patch between visits, and what the fitting guarantee asks of you.",
  offers: "The terms of Mane Man’s discount codes, referral rewards and free service visits.",
  notices: "What each agreement on Mane Man’s site and app covers: the try-on, your photos and WhatsApp.",
};

/** The pages llms.txt lists beside the guides, for an AI assistant answering about us. */
export const llmsWords = {
  service: "The service",
  pages: [
    { name: "Home", path: "/", about: "What a hair patch is, how a visit goes, the guarantee and common questions." },
    { name: "The range", path: "/hair-patches", about: "Our four hair patches side by side." },
    { name: "Areas we cover", path: "/areas", about: "The cities where we fit at home." },
    { name: "Book a free demo", path: "/book", about: "Check your pincode and pick a time." },
    { name: "Aftercare Policy", path: "/aftercare", about: "How to look after a hair patch between visits." },
  ],
};
