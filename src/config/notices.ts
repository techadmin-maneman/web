// The consent notices, word for word from the design (Mane Man Site v2). A
// consent row records which version the person saw, so a published version is
// never edited: change the wording by adding a new version and pointing
// CURRENT_NOTICE at it. test/worker/privacy/notices.test.ts fails if a published text
// changes.

import type { ConsentPurpose, ConsentSource } from "../policy/consents.ts";
import {
  BOOKING_BOTH,
  BOOKING_BOTH_V2,
  BOOKING_OWN_RECORD,
  BOOKING_OWN_RECORD_V2,
  BOOKING_REFERRAL_CARDS,
} from "./booking-photo-lines.ts";
import { NAMING_LINE, oneLine, type OneLine } from "./notice-sections.ts";

export { NOTICE_SECTIONS, type NoticeSection } from "./notice-sections.ts";

/** The agreements given on the public site, and the consents switched in the client app. */
export type NoticePurpose = "contact" | "tryon_photo" | "result_delivery" | ConsentPurpose;

/** A notice a screen lays out in parts: its title, rows each naming what it says of, and the agreement last. */
export interface NoticeLayout {
  readonly title: string;
  readonly rows: readonly { readonly label: string; readonly says: string }[];
  readonly agreement: string;
}

interface Notice {
  readonly version: string;
  readonly purpose: NoticePurpose;
  /** Every line of text shown with the agreement, in order: for a one-line notice, the line and its section's words. */
  readonly text: readonly string[];
  /** Its parts, for a screen that lays them out (the try-on's consent): `text` is them in order. */
  readonly layout?: NoticeLayout;
  /** A one-line notice: the line shown, and the section of the site's /notices page it links to (ADR 0219). */
  readonly line?: OneLine;
}

/** A notice in parts, and its text: the title, each row as "label: what it says", and the agreement. */
function laidOut<V extends string>(version: V, purpose: NoticePurpose, layout: NoticeLayout) {
  const rows = layout.rows.map((row) => `${row.label}: ${row.says}`);
  return { version, purpose, layout, text: [layout.title, ...rows, layout.agreement] };
}

/**
 * The one line under a city page's hero form (docs/decisions/0364-the-form-in-the-city-hero.md), in place of /book's
 * two boxes and its line on our ads, which the Privacy Policy tells of: its words in parts, each document a link.
 */
export const LANDING_LINE = {
  version: "landing-line-v1",
  before: "By booking, you agree to our ",
  terms: "Terms",
  between: " and ",
  privacy: "Privacy Policy",
  after: ", and to WhatsApp updates.",
} as const;
const { before, terms, between, privacy, after } = LANDING_LINE;
const LANDING_LINE_SAYS = before + terms + between + privacy + after;

/** The same line in Hindi, on the booking form inside WhatsApp (docs/decisions/0376-booking-inside-whatsapp.md). */
const BOOKING_LINE_HINDI = "बुक करके आप हमारी शर्तों, प्राइवेसी पॉलिसी और WhatsApp अपडेट से सहमत होते हैं।";

/** Where we do not come yet, that form's screen: pressing its button asks to be told, so the button is the agreement. */
const WHATSAPP_WAITLIST = ["Gurgaon only, for now.", "Tell me when you are"];
const WHATSAPP_WAITLIST_HINDI = ["फ़िलहाल सिर्फ़ गुड़गांव में।", "जब आएं तो बताएं"];

/** The booking form's line on /book and on an invite's page, as it was. */
const CONSULTATION_LINE = "You may contact me on WhatsApp about this consultation.";

/** The same line since it starts ticked (ADR 0213). */
const CONFIRMATION_LINE = "Send my booking confirmation and updates via WhatsApp.";

/**
 * The try-on's section of /notices as photo-v7 and gate-v7 showed it, written out: the section's rows changed with
 * gate-v8, and a published version's words never change.
 */
const TRY_ON_ROWS_V7 = [
  "Used for: Making your look, which we send to the WhatsApp number you give and show here once it’s ready. If you book a visit, a small copy of your photo is kept in your Mane Man account as your before photo.",
  "Kept for: An hour, then deleted automatically. The small copy stays with your look for 14 days at most. If you book a visit in that time, we keep it until you ask us to delete it, and the look until the photos of your first fit are taken.",
  "Training: Never used to train any model.",
  "Shared with: YouCam (Perfect Corp), which makes the look and keeps its copy of your photo for 30 days, and WhatsApp, which delivers it.",
  "Marketing: None. No password and no account either.",
  "To withdraw: Message us and it is deleted the same day.",
];

/** The try-on photo's line, the same in photo-v7 and photo-v8. */
const PHOTO_LINE = {
  says: "By using this photo, you agree to our try-on notice.",
  link: "try-on notice",
  section: "try-on",
} as const;

/** The try-on gate's line, the same in gate-v7 and gate-v8. */
const GATE_LINE = {
  says: "By sending it, you agree to our try-on notice.",
  link: "try-on notice",
  section: "try-on",
} as const;

/** The photo's line in Hindi, on the try-on form inside WhatsApp (docs/decisions/0379-the-try-on-inside-whatsapp.md). */
const PHOTO_LINE_HINDI = {
  says: "यह फ़ोटो इस्तेमाल करके आप हमारे ट्राई-ऑन नोटिस से सहमत होते हैं।",
  link: "ट्राई-ऑन नोटिस",
  section: "try-on",
} as const;

export const NOTICES = [
  {
    // The booking form's consent checkbox.
    version: "booking-v1",
    purpose: "contact",
    text: ["I agree to be contacted about this visit. I have read how my details are used."],
  },
  {
    // The try-on consent screen, before the photograph is taken.
    version: "photo-v1",
    purpose: "tryon_photo",
    text: [
      "What happens to your photograph.",
      "Used for: Generating your simulation. Nothing else.",
      "Kept for: Thirty days, then deleted automatically.",
      "Training: Never used to train any model.",
      "Shared with: Nobody outside Mane Man.",
      "To withdraw: Message us and it is deleted the same day.",
      "I understand, and I agree to my photograph being used this way.",
    ],
  },
  {
    // The gate that asks where to send the result.
    version: "gate-v1",
    purpose: "result_delivery",
    text: [
      "The full-size image is on the next screen. We also send a copy to your WhatsApp so it is not lost when you close the browser.",
      "Where should we send it?",
      "The result opens on the next screen either way. The number is so we can send you a copy.",
      "No password, no account, no marketing. Your photograph is deleted after thirty days.",
    ],
  },
  // A client's try-on is kept (docs/decisions/0084-a-clients-try-on-is-kept.md).
  // PLACEHOLDER: the words await counsel (docs/open-points.md, item 146). Staging records them; if counsel changes
  // them, the new words are photo-v3 and gate-v3.
  {
    version: "photo-v2",
    purpose: "tryon_photo",
    text: [
      "What happens to your photograph.",
      "Used for: Generating your simulation. If you book a visit, a small copy is also kept in your Mane Man account as your before photo.",
      "Kept for: Thirty days at most, then deleted automatically. If you book a visit while your simulation is kept, we keep the small copy until you ask us to delete it, and the simulation until the photographs of your first fit are taken.",
      "Training: Never used to train any model.",
      "Shared with: Nobody outside Mane Man.",
      "To withdraw: Message us and it is deleted the same day.",
      "I understand, and I agree to my photograph being used this way.",
    ],
  },
  {
    version: "gate-v2",
    purpose: "result_delivery",
    text: [
      "The full-size image is on the next screen. We also send a copy to your WhatsApp so it is not lost when you close the browser.",
      "Where should we send it?",
      "The result opens on the next screen either way. The number is so we can send you a copy.",
      "No password, no account, no marketing. Your photograph is deleted after thirty days, unless you book a visit: then a small copy stays in your Mane Man account as your before photo, and the simulation until your first fit is photographed.",
    ],
  },
  // The look goes to WhatsApp only (docs/decisions/0104-the-try-ons-look-on-whatsapp-only.md): v2's words without
  // the promise of a result on screen.
  {
    version: "photo-v3",
    purpose: "tryon_photo",
    text: [
      "What happens to your photograph.",
      "Used for: Generating your simulation, which is sent to your WhatsApp and never shown on this site. If you book a visit, a small copy is also kept in your Mane Man account as your before photo.",
      "Kept for: Thirty days at most, then deleted automatically. If you book a visit while your simulation is kept, we keep the small copy until you ask us to delete it, and the simulation until the photographs of your first fit are taken.",
      "Training: Never used to train any model.",
      "Shared with: Nobody outside Mane Man.",
      "To withdraw: Message us and it is deleted the same day.",
      "I understand, and I agree to my photograph being used this way.",
    ],
  },
  {
    version: "gate-v3",
    purpose: "result_delivery",
    text: [
      "Your simulation is sent to your WhatsApp, and only there: for your privacy, it is never shown on this site.",
      "Where should we send it?",
      "We make your simulation once we have your number, and send it there on WhatsApp.",
      "No password, no account, no marketing. Your photograph is deleted after thirty days, unless you book a visit: then a small copy stays in your Mane Man account as your before photo, and the simulation until your first fit is photographed.",
    ],
  },
  // Who the photograph reaches and how long it is kept, as the code does it. "No marketing" holds because a try-on
  // never reaches the CRM. Every build of the site shows these. PLACEHOLDER: awaits counsel.
  {
    version: "photo-v4",
    purpose: "tryon_photo",
    text: [
      "What happens to your photograph.",
      "Used for: Generating your simulation, which is sent to your WhatsApp and never shown on this site. If you book a visit, a small copy is also kept in your Mane Man account as your before photo.",
      "Kept for: An hour, then deleted automatically. The small copy stays with your simulation for fourteen days at most. If you book a visit in that time, we keep it until you ask us to delete it, and the simulation until the photographs of your first fit are taken.",
      "Training: Never used to train any model.",
      "Shared with: AILabTools, which makes the look, and WhatsApp, which delivers it.",
      "To withdraw: Message us and it is deleted the same day.",
      "I understand, and I agree to my photograph being used this way.",
    ],
  },
  // photo-v4's words with who makes the look now: YouCam, which keeps its own copy for thirty days. PLACEHOLDER: awaits
  // counsel.
  laidOut("photo-v5", "tryon_photo", {
    title: "What happens to your photograph.",
    rows: [
      {
        label: "Used for",
        says: "Generating your simulation, which is sent to your WhatsApp and never shown on this site. If you book a visit, a small copy is also kept in your Mane Man account as your before photo.",
      },
      {
        label: "Kept for",
        says: "An hour, then deleted automatically. The small copy stays with your simulation for fourteen days at most. If you book a visit in that time, we keep it until you ask us to delete it, and the simulation until the photographs of your first fit are taken.",
      },
      { label: "Training", says: "Never used to train any model." },
      {
        label: "Shared with",
        says: "YouCam (Perfect Corp), which makes the look and keeps its copy of your photograph for thirty days, and WhatsApp, which delivers it.",
      },
      { label: "To withdraw", says: "Message us and it is deleted the same day." },
    ],
    agreement: "I understand, and I agree to my photograph being used this way.",
  }),
  // photo-v5's words with the look shown on the page as well, once ready (ADR 0214). PLACEHOLDER: awaits counsel.
  laidOut("photo-v6", "tryon_photo", {
    title: "What happens to your photograph.",
    rows: [
      {
        label: "Used for",
        says: "Generating your simulation, which is sent to your WhatsApp and shown here once it’s ready. If you book a visit, a small copy is also kept in your Mane Man account as your before photo.",
      },
      {
        label: "Kept for",
        says: "An hour, then deleted automatically. The small copy stays with your simulation for fourteen days at most. If you book a visit in that time, we keep it until you ask us to delete it, and the simulation until the photographs of your first fit are taken.",
      },
      { label: "Training", says: "Never used to train any model." },
      {
        label: "Shared with",
        says: "YouCam (Perfect Corp), which makes the look and keeps its copy of your photograph for thirty days, and WhatsApp, which delivers it.",
      },
      { label: "To withdraw", says: "Message us and it is deleted the same day." },
    ],
    agreement: "I understand, and I agree to my photograph being used this way.",
  }),
  {
    version: "gate-v4",
    purpose: "result_delivery",
    text: [
      "Your simulation is sent to your WhatsApp, and only there: for your privacy, it is never shown on this site.",
      "Where should we send it?",
      "We make your simulation once we have your number, and send it there on WhatsApp.",
      "No password, no account, no marketing. Your photograph is deleted within the hour. If you book a visit, a small copy stays in your Mane Man account as your before photo, and the simulation until your first fit is photographed.",
    ],
  },
  // gate-v4's words with what stays of the photograph for one who books nothing: a small copy, with the look, for
  // fourteen days at most, as photo-v4 says. PLACEHOLDER: awaits counsel (docs/open-points.md, item 146).
  {
    version: "gate-v5",
    purpose: "result_delivery",
    text: [
      "Your simulation is sent to your WhatsApp, and only there: for your privacy, it is never shown on this site.",
      "Where should we send it?",
      "We make your simulation once we have your number, and send it there on WhatsApp.",
      "No password, no account, no marketing. Your photograph is deleted within the hour; a small copy stays with your look for up to 14 days. If you book a visit in that time, the copy stays in your Mane Man account as your before photo, and the simulation until your first fit is photographed.",
    ],
  },
  // gate-v5's words with the look shown on the page as well, once ready, to the browser that proved the number,
  // as photo-v6 says. PLACEHOLDER: awaits counsel (docs/open-points.md, item 146).
  {
    version: "gate-v6",
    purpose: "result_delivery",
    text: [
      "Your simulation is sent to your WhatsApp, and shown here once it’s ready.",
      "Where should we send it?",
      "We make your simulation once we have your number, and send it there on WhatsApp.",
      "No password, no account, no marketing. Your photograph is deleted within the hour; a small copy stays with your look for up to 14 days. If you book a visit in that time, the copy stays in your Mane Man account as your before photo, and the simulation until your first fit is photographed.",
    ],
  },
  // The five consents (docs/decisions/0049-dpdp.md), as the client app's profile names them.
  // Counsel's sign-off is outstanding.
  {
    version: "photos-own-record-v1",
    purpose: "photos_own_record",
    text: ["Photographs for your own record"],
  },
  {
    version: "photos-own-record-v2",
    purpose: "photos_own_record",
    text: ["Photographs taken for your visit record"],
  },
  {
    // With the four lines the design shows before a client turns their card on (Client App, F3).
    version: "photos-referral-cards-v1",
    purpose: "photos_referral_cards",
    text: [
      "Photographs on referral cards",
      "Anyone you send this card to can see your photographs.",
      "They can forward it, and so can anyone who receives it.",
      "You can switch it off at any time, and new opens will show our house example instead.",
      "Cards already delivered stay in people’s chats. We cannot take those back.",
    ],
  },
  {
    // The four lines, and the line beside them that names the referrer on the invite.
    version: "photos-referral-cards-v2",
    purpose: "photos_referral_cards",
    text: [
      "Photographs on referral cards",
      "Anyone you send this card to can see your photographs.",
      "They can forward it, and so can anyone who receives it.",
      "You can switch it off at any time, and new opens will show our house example instead.",
      "Cards already delivered stay in people’s chats. We cannot take those back.",
      "Your first name appears on your invite.",
    ],
  },
  // Given by booking a visit in the app: each purpose's notice is every line the pay step showed.
  { version: "photos-own-record-booking-v1", purpose: "photos_own_record", text: BOOKING_BOTH },
  { version: "photos-referral-cards-booking-v1", purpose: "photos_referral_cards", text: BOOKING_BOTH },
  { version: "photos-own-record-booking-alone-v1", purpose: "photos_own_record", text: BOOKING_OWN_RECORD },
  {
    version: "photos-referral-cards-booking-alone-v1",
    purpose: "photos_referral_cards",
    text: BOOKING_REFERRAL_CARDS,
  },
  { version: "photos-own-record-booking-v2", purpose: "photos_own_record", text: BOOKING_BOTH_V2 },
  { version: "photos-referral-cards-booking-v2", purpose: "photos_referral_cards", text: BOOKING_BOTH_V2 },
  { version: "photos-own-record-booking-alone-v2", purpose: "photos_own_record", text: BOOKING_OWN_RECORD_V2 },
  {
    version: "photos-marketing-v1",
    purpose: "photos_marketing",
    text: ["Photographs in our marketing"],
  },
  {
    version: "whatsapp-visits-v1",
    purpose: "whatsapp_visits",
    text: ["WhatsApp about your visits"],
  },
  {
    // The booking sheet's reminder box as it first read: it named the reminder alone, though the yes covers every
    // message about a visit.
    version: "whatsapp-visits-booking-v1",
    purpose: "whatsapp_visits",
    text: ["Remind me on WhatsApp the day before"],
  },
  {
    // The booking sheet's box from then: what the yes covers.
    version: "whatsapp-visits-booking-v2",
    purpose: "whatsapp_visits",
    text: ["Send me visit updates on WhatsApp"],
    line: { says: "Send me visit updates on WhatsApp", link: null, section: "whatsapp" },
  },
  {
    // As the waitlist asks it (design/phase2/Referral and Waitlist).
    version: "whatsapp-launches-v1",
    purpose: "whatsapp_launches",
    text: ["Tell me when you launch in my area."],
    line: { says: "Tell me when you launch in my area.", link: null, section: "whatsapp" },
  },
  // The referral landing's own lines (design/phase2/Referral and Waitlist, C2 and C3; ADR 0048).
  {
    version: "referral-consultation-v1",
    purpose: "whatsapp_visits",
    text: [CONSULTATION_LINE],
  },
  {
    // The same line on the site's /book. Older /book rows name referral-consultation-v1; their source tells them apart.
    version: "site-consultation-v1",
    purpose: "whatsapp_visits",
    text: [CONSULTATION_LINE],
  },
  {
    version: "referral-consultation-v2",
    purpose: "whatsapp_visits",
    text: [CONFIRMATION_LINE],
    line: { says: CONFIRMATION_LINE, link: null, section: "whatsapp" },
  },
  {
    version: "site-consultation-v2",
    purpose: "whatsapp_visits",
    text: [CONFIRMATION_LINE],
    line: { says: CONFIRMATION_LINE, link: null, section: "whatsapp" },
  },
  // A city page's hero form: the line is the agreement, so the booking it hands to /book records it too.
  { version: LANDING_LINE.version, purpose: "whatsapp_visits", text: [LANDING_LINE_SAYS] },
  { version: "booking-line-hi-v1", purpose: "whatsapp_visits", text: [BOOKING_LINE_HINDI] },
  { version: "whatsapp-waitlist-v1", purpose: "contact", text: WHATSAPP_WAITLIST },
  { version: "whatsapp-waitlist-hi-v1", purpose: "contact", text: WHATSAPP_WAITLIST_HINDI },
  { version: "whatsapp-waitlist-alert-v1", purpose: "whatsapp_launches", text: WHATSAPP_WAITLIST },
  { version: "whatsapp-waitlist-alert-hi-v1", purpose: "whatsapp_launches", text: WHATSAPP_WAITLIST_HINDI },
  {
    version: "waitlist-v1",
    purpose: "contact",
    text: ["You may contact me about this request."],
    line: { says: "You may contact me about this request.", link: null, section: "whatsapp" },
  },
  // One line each, in words of their own, linking to its section of the site's /notices page. The lines
  // whose words stayed keep their versions above, with the link beside them. The try-on's two recorded the section's
  // rows as they then were.
  { version: "photo-v7", purpose: "tryon_photo", line: PHOTO_LINE, text: [PHOTO_LINE.says, ...TRY_ON_ROWS_V7] },
  { version: "gate-v7", purpose: "result_delivery", line: GATE_LINE, text: [GATE_LINE.says, ...TRY_ON_ROWS_V7] },
  // gate-v7's line, with the section telling of the look shared to Meta and Google for our ads (ADR 0362). Approved
  // by counsel, 3 Dec 2026.
  oneLine("gate-v8", "result_delivery", GATE_LINE),
  // photo-v7's line, recording the section's rows as gate-v8 shows them, so the photo and the gate agree to one text.
  oneLine("photo-v8", "tryon_photo", PHOTO_LINE),
  // The try-on form inside WhatsApp: the photo's line is its only one, so it is the agreement to the look being sent too.
  oneLine("whatsapp-look-v1", "result_delivery", PHOTO_LINE),
  oneLine("whatsapp-photo-hi-v1", "tryon_photo", PHOTO_LINE_HINDI),
  oneLine("whatsapp-look-hi-v1", "result_delivery", PHOTO_LINE_HINDI),
  oneLine("photos-referral-cards-v3", "photos_referral_cards", {
    says: "Your before and after goes on the card your friends see, with your first name.",
    link: null,
    section: "photos",
  }),
] as const satisfies readonly Notice[];

/** A notice's version: a misspelt one is a type error, never a consent recorded on words nobody was shown. */
export type NoticeVersion = (typeof NOTICES)[number]["version"];

/** The lines the referral landing shows, by what they are given for. */
export const LANDING_NOTICES = {
  consultation: "referral-consultation-v2",
  waitlist: "waitlist-v1",
} as const satisfies Readonly<Record<string, NoticeVersion>>;

/** What a waitlist's two agreements are recorded under: to be contacted, and to be told when we come. */
export interface WaitlistNotices {
  readonly contact: NoticeVersion;
  readonly launches: NoticeVersion;
}

/**
 * The line under /book's first button (docs/decisions/0288-attribution-and-conversions.md): what the details are used
 * for, with the privacy policy's section on it linked. Each lead keeps the version it was shown, so new words take a
 * new version.
 */
export const AD_NOTICE = {
  version: "ad-measurement-v1",
  says: "We use these details to contact you, and share them hashed with Google and Meta to measure our ads.",
  link: "Privacy Policy",
} as const;

/** The booking form's agreement, by the page it is given on: the same line, named for where it was given. */
export const CONSULTATION_NOTICES = {
  site_booking: "site-consultation-v2",
  referral_landing: LANDING_NOTICES.consultation,
  whatsapp_booking: LANDING_LINE.version,
} as const satisfies Readonly<Record<string, NoticeVersion>>;

/**
 * The line beside an invite that tells the friend their referrer hears of their fit, by the page that shows it: the
 * invite's own page, or /book with the invite this browser remembers. An attribution records the one the friend saw,
 * so new words take a new version (test/node/site/site-referral-reward.test.ts holds each version's words).
 */
export const TOLD_NOTICES = { landing: "invite-told-landing-v1", book: "invite-told-book-v1" } as const;
export type ToldNotice = (typeof TOLD_NOTICES)[keyof typeof TOLD_NOTICES];

/**
 * The version shown today for each purpose. The try-on records only its current two: every earlier version says
 * something about the photograph or the look that is no longer true.
 */
export const CURRENT_NOTICE: Readonly<Record<NoticePurpose, NoticeVersion>> = {
  contact: "booking-v1",
  tryon_photo: "photo-v8",
  result_delivery: "gate-v8",
  photos_own_record: "photos-own-record-v2",
  photos_referral_cards: "photos-referral-cards-v3",
  photos_marketing: "photos-marketing-v1",
  whatsapp_visits: "whatsapp-visits-v1",
  whatsapp_launches: "whatsapp-launches-v1",
};

/**
 * The gate's notices that tell of a look shared going to Meta and Google for our ads: a try-on's look is told to them
 * only under one of these. A new gate notice that says it is added here by name.
 */
export const AD_SHARING_GATE_NOTICES: readonly NoticeVersion[] = ["gate-v8", "whatsapp-look-v1", "whatsapp-look-hi-v1"];

/** The booking sheet's reminder box, a yes to WhatsApp about visits in words of its own. */
export const REMINDER_NOTICE: NoticeVersion = "whatsapp-visits-booking-v2";

/** The notice a switch in the app is recorded under: the words of the screen it was made on. */
export function switchNotice(purpose: ConsentPurpose, source: ConsentSource | null): NoticeVersion {
  if (source === "app_booking" && purpose === "whatsapp_visits") return REMINDER_NOTICE;
  return CURRENT_NOTICE[purpose];
}

/**
 * The notices a consent given by booking is recorded under, by whether the pay step asked for both
 * photograph purposes or for one alone. The profile's switch goes on recording CURRENT_NOTICE.
 */
export const BOOKING_NOTICES = {
  both: {
    photos_own_record: "photos-own-record-booking-v2",
    photos_referral_cards: "photos-referral-cards-booking-v2",
  },
  alone: {
    photos_own_record: "photos-own-record-booking-alone-v2",
    photos_referral_cards: "photos-referral-cards-booking-alone-v1",
  },
} as const satisfies Readonly<Record<string, Readonly<Record<string, NoticeVersion>>>>;

/** A line that is the naming line, or a /notices row that says it ("Your name: …"). */
const names = (line: string): boolean => line === NAMING_LINE || line.endsWith(`: ${NAMING_LINE}`);

/** Every notice for referral cards that carries the naming line: an invite names its referrer only on one of these. */
export const NAMING_NOTICES: readonly string[] = NOTICES.filter(
  (notice: Notice) => notice.purpose === "photos_referral_cards" && notice.text.some(names),
).map((notice) => notice.version);

export function findNotice(version: string): Notice | undefined {
  return NOTICES.find((notice: Notice) => notice.version === version);
}
