// The lines our forms inside WhatsApp show, word for word: a notice in ./notices.ts holds each, and a published version's
// words never change.

/** The booking line in Hindi, on the booking form inside WhatsApp (docs/decisions/0376-booking-inside-whatsapp.md). */
export const BOOKING_LINE_HINDI = "बुक करके आप हमारी शर्तों, प्राइवेसी पॉलिसी और WhatsApp अपडेट से सहमत होते हैं।";

/** Where we do not come yet, that form's screen: pressing its button asks to be told, so the button is the agreement. */
export const WHATSAPP_WAITLIST = {
  en: ["Gurgaon only, for now.", "Tell me when you are"],
  hi: ["फ़िलहाल सिर्फ़ गुड़गांव में।", "जब आएं तो बताएं"],
};

/** The photo's line in Hindi, on the try-on form inside WhatsApp (docs/decisions/0379-the-try-on-inside-whatsapp.md). */
export const PHOTO_LINE_HINDI = {
  says: "यह फ़ोटो इस्तेमाल करके आप हमारे ट्राई-ऑन नोटिस से सहमत होते हैं।",
  link: "ट्राई-ऑन नोटिस",
  section: "try-on",
} as const;

const ASKED_ON_CALL = "Shall we message you on WhatsApp about this visit?";
/** What the assistant asks on a call that books a visit, and the version a yes to it is kept under. */
export const ON_CALL_LINE = {
  version: "whatsapp-visits-call-v1",
  says: ASKED_ON_CALL,
  line: { says: ASKED_ON_CALL, link: null, section: "whatsapp" },
} as const;
