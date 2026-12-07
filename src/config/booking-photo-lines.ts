// The pay step's lines on photographs, part of the consent notices (./notices.ts): a published text is never edited.

import { NAMING_LINE } from "./notice-sections.ts";

/**
 * The pay step's lines, when booking a visit in the app also agrees to the photograph purposes the client has never
 * decided on (ADR 0080): for both, or for one asked alone. The app shows them word for word
 * (apps/app/src/booking/consents.ts; test/node/front-ends/app-consent-lines.test.ts).
 */
export const BOOKING_BOTH = [
  "By booking this visit, you also agree to photographs for your own record and on referral cards.",
  "Anyone you send this card to can see your photographs.",
  "They can forward it, and so can anyone who receives it.",
  "You can switch it off at any time, and new opens will show our house example instead.",
  "Cards already delivered stay in people’s chats. We cannot take those back.",
  NAMING_LINE,
  "You can switch either off in Profile.",
];
export const BOOKING_OWN_RECORD = [
  "By booking this visit, you also agree to photographs for your own record.",
  "You can switch it off in Profile.",
];
export const BOOKING_REFERRAL_CARDS = [
  "By booking this visit, you also agree to photographs on referral cards.",
  "Anyone you send this card to can see your photographs.",
  "They can forward it, and so can anyone who receives it.",
  "You can switch it off at any time, and new opens will show our house example instead.",
  "Cards already delivered stay in people’s chats. We cannot take those back.",
  NAMING_LINE,
  "You can switch it off in Profile.",
];

/** The same lines, with the photographs for the client's record said to be taken for their visit record. */
export const BOOKING_BOTH_V2 = [
  "By booking this visit, you also agree to photographs taken for your visit record and used on referral cards.",
  ...BOOKING_BOTH.slice(1),
];
export const BOOKING_OWN_RECORD_V2 = [
  "By booking this visit, you also agree to photographs taken for your visit record.",
  "You can switch it off in Profile.",
];
