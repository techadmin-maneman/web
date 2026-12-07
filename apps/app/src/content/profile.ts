// The profile: the address, what the client has agreed to, and the account.

import { CLIENT_WORDS } from "@maneman/web-kit/client-words";
import { timeOfDay, UNBROKEN } from "@rules/lib/time-range.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** What ops typed, ended as a sentence is. */
const ended = (typed: string): string => (/[.!?]$/.test(typed) ? typed : `${typed}.`);

/** What every visit's photographs are. */
export const VISIT_PHOTOS =
  "Photos at every visit: five angles, for your record. Only you and your technician see them.";

/** The profile's list, under the client's initials (design/client-redesign, the profile screen). */
export const profileMenu = {
  hairSystem: "Your hair system",
  hairSystemMeta: (name: string) => keptWhole(`${name} · every one you’ve worn`),
  payments: "Payments and invoices",
  paymentsMeta: "Receipts and refunds",
  issues: "Issues",
  issuesMeta: (open: number) => keptWhole(`${String(open)} open`),
  issuesNone: "Anything off with a visit, your hair system or a payment",
  address: "Address and access notes",
  addressNone: "Add your address",
  privacy: "Privacy and messages",
  privacyMeta: "Photos, WhatsApp updates, app use",
  help: "Help on WhatsApp",
  account: "Account",
  accountMeta: "Mobile number, your data, delete account",
  terms: "Terms",
  privacyPolicy: "Privacy",
} as const;

/** The profile's own pages' titles. */
export const profilePages = {
  address: "Address",
  addressLede: "Your technician sees this before every visit.",
  privacy: "Privacy and messages",
  account: "Account",
  number: "Mobile number",
  data: "Your data",
} as const;

export const profile = {
  back: "Back",
  where: "Your address",
  editAddress: "Edit address and access notes",
  noAddress: "No address yet. Add it so your technician can find you.",
  addAddress: "Add your address and access notes",
  // A typed address Google could not place: the technician's arrival is not checked against it.
  unpinned: "We couldn’t place this address on the map.",
  findBuilding: "Search for your building",
  // The client types the landmark as they like, so it shows as typed.
  landmark: "Landmark",
  // An address the client gave ops on the phone, which ops saved for them (ADR 0092).
  givenToOps: (date: string) =>
    keptWhole(`You gave us this address by phone on ${date}. Change it if anything’s wrong.`),
  form: {
    // The building search (ADR 0054) is an addition to the form and never a gate: every field below still works
    // typed, and an address with no building chosen saves without a pin.
    building: {
      label: "Search for your building",
      hint: "Search for your building or society, so your technician can find you.",
      unavailable: "Search isn’t available right now. Type your address below instead.",
      found: (count: number) => keptWhole(count === 1 ? "1 building found" : `${String(count)} buildings found`),
      // Google asks for their name against suggestions shown without a map.
      attribution: "Google Maps",
    },
    flat: "Flat or house number",
    floor: "Floor (optional)",
    tower: "Tower or block (optional)",
    landmark: "Landmark (optional)",
    // The flat is asked for on its own above, so this line is the building or the street the house is on.
    line1: CLIENT_WORDS.addressLine,
    line2: "Street (optional)",
    locality: "Sector or area",
    city: "City",
    pincode: "Pincode",
    accessNotes: "Access notes (optional)",
    accessHint: CLIENT_WORDS.accessHint,
    save: "Save",
    cancel: "Cancel",
    invalid: "Add your flat or house number, building or street, area, city and 6-digit pincode.",
    // A pincode we do not come to, and a move to another city while a visit is booked.
    notServed: (pincode: string) => keptWhole(`We don’t come to ${pincode} yet.`),
    waitlist: "Join the waitlist",
    visitBooked: "You have a visit booked in this city. To move to another, message us first.",
    message: "Message us",
  },
  /** The page's two groups of switches, as drawn: the photographs, then WhatsApp. */
  groups: { photos: "Your photos", whatsapp: "WhatsApp" },
  purposes: {
    photos_own_record: "Photographs taken for your visit record",
    photos_referral_cards: "On invite cards I send",
    photos_marketing: "In Mane Man marketing",
    whatsapp_visits: "About my visits and issues",
    // The waitlist's launch alert, beside the four consents.
    whatsapp_launches: "About new services and cities",
  },
  /** Beneath a switch: what it covers, and what being off means for the photographs. */
  purposeNotes: {
    whatsapp_visits: "Reminders, confirmations, receipts, replies",
  } as Readonly<Partial<Record<string, string>>>,
  purposeOff: {
    photos_referral_cards: "Off. Friends see the Mane Man example card",
    photos_marketing: "Off unless you switch it on",
  } as Readonly<Partial<Record<string, string>>>,
  /**
   * Measuring how the app is used, beneath the consents: on until turned off, so not a consent (docs/posthog/DESIGN.md,
   * 5.6). The recordings hide every word and picture. The note lists what it covers, as a consent's does, so it stands
   * whether the switch is on or off.
   */
  usage: {
    group: "This app",
    name: "Help improve the app",
    note: "Screens and taps, and some screen recordings with all text and photos hidden",
    off: "Off. How you use the app isn’t measured.",
  },
  /** Beneath the switches. */
  switchingOff: "Switching off a photo choice stops new uses. Invites already sent stay in those chats.",
  given: (date: string) => keptWhole(`Given ${date}`),
  // What switching off visit messages means, since ops then call instead.
  visitsOff: "No visit updates on WhatsApp. We’ll call you about any change.",
  // Every visit is photographed for the client's record, so there is no switch for it, only this line.
  visitPhotos: VISIT_PHOTOS,
  // A switch the API did not answer stays as it was.
  switchFailed: "Couldn’t save that. Try again.",
  /**
   * The line shown before a card is turned on, as its notice says it, which names the referrer on their invite
   * (ADR 0025, item 24); its link opens the rest of the notice.
   */
  referralCards: {
    line: "Your before and after goes on the card your friends see, with your first name.",
    confirm: "Switch on",
    cancel: "Keep it off",
  },
  change: {
    label: "Mobile number",
    body: "We send a code to both numbers, then confirm with you.",
    prefix: "+91",
    placeholder: "New number",
    /** The box's name to a screen reader, which shows none. */
    newNumber: "New mobile number",
    start: "Change number",
    invalid: "Enter a 10-digit mobile number, not the one you use now.",
    codes: "Enter the code sent to each number.",
    oldCode: "Code sent to your current number",
    newCode: (number: string) => keptWhole(`Code sent to ${number}`),
    check: "Check the codes",
    proven: "Code accepted.",
    waiting: (number: string) => keptWhole(`We’ll confirm the change to ${number} with you, then it takes effect.`),
    withdraw: "Withdraw this change",
    failed: "That didn’t go through. Try again.",
    limited: "You’ve started three changes today. Try again tomorrow.",
    // What ops decided about the last change, for 30 days after. The reason is ops' own words.
    confirmed: (number: string, date: string) => keptWhole(`Your number was changed to ${number} on ${date}.`),
    rejected: (number: string, date: string) => keptWhole(`On ${date} we didn’t change your number to ${number}.`),
    why: (reason: string) => keptWhole(`Our reason: ${ended(reason)}`),
  },
  // Where the client is signed in (docs/decisions/0029-sessions.md).
  sessions: {
    label: "Signed in on",
    thisDevice: "This device",
    unknown: "A browser",
    used: (date: string) => keptWhole(`Last used ${date}`),
    signOut: "Sign out",
    /** The button's name to a screen reader, which hears every row's "Sign out". */
    signOutOf: (device: string) => keptWhole(`Sign out ${device}`),
    signOutOthers: "Sign out everywhere else",
    /** Asked before every other device is signed out, which cannot be undone. */
    confirmOthers: "Sign out of every other device?",
    yes: "Sign out",
    no: "Keep them",
    failed: "That didn’t go through. Try again.",
    notLoaded: "Where you’re signed in didn’t load.",
  },
  support: {
    /** "We reply within an hour, 9 am–9 pm daily." */
    hint: (within: string, hours: string) => keptWhole(`We reply within ${within}, ${hours} daily.`),
    /** How soon Care answer, as the card says it: "an hour", "2 hours", "30 minutes". */
    within: (minutes: number) => {
      if (minutes === 60) return "an hour";
      if (minutes % 60 === 0) return `${String(minutes / 60)} hours`;
      return `${String(minutes)} minutes`;
    },
    /** Their named Care person, before when Care reply: "Asha, your Care person · We reply within …". */
    named: (person: string, hint: string) => keptWhole(`${person}, your Care person · ${hint}`),
    /** "9 am–9 pm" */
    hours: (opens: string, closes: string) => keptWhole(`${opens}–${closes}`),
    /** A time of the day, minutes past midnight, as the card says it: "9:30 am", "12 noon", "7 pm". */
    time: (minute: number) =>
      timeOfDay(
        `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`,
        UNBROKEN,
      ),
  },
  // The client's rights over their data (docs/decisions/0049-dpdp.md).
  data: {
    label: "Your data",
    download: "Download my data",
    raise: "Raise a concern about my data",
    field: "Your concern",
    send: "Send",
    cancel: "Not now",
    // Beside support's "Replies the same day": the 30 days is the most a concern can take, not the usual.
    /** The law's most days for an answer, from the API; none in a Home kept from before it said. */
    sent: (days: number | null) =>
      keptWhole(
        days === null
          ? "Received. We’ll reply here and on WhatsApp, usually the same day."
          : `Received. We’ll reply here and on WhatsApp, usually the same day and always within ${String(days)} days.`,
      ),
    failed: "That didn’t go through. Try again.",
    limited: "You’ve reached today’s limit. Send it tomorrow, or message us on WhatsApp.",
    // The client's latest concerns, each with our answer once given.
    concerns: "Your concerns",
    concern: (date: string, status: string) => keptWhole(`Your concern of ${date} · ${status}`),
    waiting: "Awaiting our reply",
    answered: (date: string) => keptWhole(`Answered ${date}`),
    answer: (response: string) => keptWhole(`Our answer: ${response}`),
  },
  deletion: {
    label: "Delete account",
    /** The law's days to act and years invoices are kept, from the API; none in a Home kept from before it said. */
    body: (law: { readonly days: number; readonly years: number } | null) =>
      keptWhole(
        law === null
          ? "Visits and payments are settled first, and invoices are kept as the law requires."
          : `We act on your request within ${String(law.days)} days. Visits and payments are settled first, and invoices are kept for ${String(law.years)} years, as the law requires.`,
      ),
    request: "Request deletion",
    confirm: "Ask us to delete your account? We’ll confirm on WhatsApp before anything is deleted.",
    yes: "Yes, request deletion",
    no: "Keep my account",
    requested: (date: string) => keptWhole(`Deletion requested on ${date}. We’ll confirm on WhatsApp.`),
    failed: "Couldn’t send your request. Try again.",
    // A request ops rejected, shown for 30 days with their reason, which is their own words.
    rejected: (date: string) => keptWhole(`On ${date} we didn’t delete your account.`),
    why: (reason: string) => keptWhole(`Our reason: ${ended(reason)}`),
    disagree: "Message us if you disagree, or ask again.",
  },
  // Signing out ends the session on this device.
  logout: "Sign out",
  // Only the API can end the session, so a logout it did not answer leaves the client logged in.
  logoutFailed: "Couldn’t sign you out. Try again.",
} as const;
