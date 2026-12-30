// What each WhatsApp template's variables might say, for WhatsApp's reviewers and for a message shown to staff: our
// params in our order (src/config/message-templates.ts), which each approved template puts in its own. Every name and
// number is made up.

import { inForce, type TemplateForm } from "../../config/approved-templates.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import type { VisitType } from "../../config/visit-types.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { isOwnMessage, OWN_DETAILS, type WordedMessage } from "../../policy/own-messages.ts";
import { hindiParams, hindiVisitParams } from "../../policy/hindi-messages.ts";

/** A visit's params: first name, visit, day, arrival, technician, amount, reference, refund to, minutes, back. */
const VISIT = [
  "Rohit",
  "service visit",
  "Thu 24 Sep",
  "11:30 am–12 pm",
  "your technician",
  "Rs. 2,000",
  "MM-1042",
  "UPI",
  "20",
  "Rs. 1,500",
] as const;

/** What ops call each of a visit's params. */
const VISIT_NAMES = [
  "first name",
  "visit",
  "day",
  "arrival time",
  "technician",
  "amount",
  "reference",
  "refunded to",
  "minutes",
  "amount back",
] as const;

/** A referral's params: first name, friend's name, visits, by when, the friend's. */
const REFERRAL = ["Rohit", "Karan", "3 service visits", "31 Dec 2026", "3 service visits"] as const;

const REFERRAL_NAMES = ["first name", "friend’s name", "visits", "use by", "friend’s visits"] as const;

const withVisit = (changes: Record<number, string>): readonly string[] =>
  VISIT.map((value, index) => changes[index + 1] ?? value);

/** A payment link's params: first name, amount, what it pays for, until when, its address. */
const payLink = (amount: string, what: string): readonly string[] => [
  "Rohit",
  amount,
  what,
  "Thu 24 Sep, 6 pm",
  "https://maneman.in/pay/sample",
];

/** A custom order's params are a visit's, with the order's number for the visit. */
const CUSTOM_ORDER = withVisit({ 2: "CU-0042", 6: "Rs. 45,000" });

/** Each submitted template's samples; one not listed takes a visit's. */
const SAMPLES: Partial<Record<TemplateName, readonly string[]>> = {
  tryon_result_v1: ["Rohit", "https://maneman.in/book"],
  login_code_v1: ["482913"],
  link_paid_v1: withVisit({ 2: "Mane Man Essential hair patch", 6: "Rs. 25,000" }),
  fit_refunded_v1: withVisit({ 2: "Mane Man Essential hair patch", 6: "Rs. 25,000" }),
  payment_link_v1: payLink("Rs. 2,000", "service visit"),
  advance_link_v1: payLink("Rs. 5,000", "Essential fit"),
  custom_order_paid_v1: CUSTOM_ORDER,
  custom_order_refunded_v1: CUSTOM_ORDER,
  move_proposed_v1: ["Rohit", "service visit", "Thu 24 Sep", "Fri 25 Sep", "11:30 am–12 pm", "your technician"],
  consultation_exists_v2: withVisit({ 2: "free demo" }),
  waitlist_listed_v1: ["Rohit", "Bandra, Mumbai"],
  waitlist_listed_alert_v1: ["Rohit", "Bandra, Mumbai"],
  launch_alert_v1: ["Rohit", "Bandra, Mumbai", "https://maneman.in/book"],
  friend_fitted_v2: REFERRAL,
  friend_fitted_each_v1: REFERRAL,
  friend_fitted_yours_v1: REFERRAL,
  friend_fitted_thanks_v1: REFERRAL,
  friend_credited_v2: ["Karan", "3 service visits", "31 Dec 2026"],
  referral_rejected_referrer_v1: ["Rohit", "Karan"],
  referral_rejected_friend_v1: ["Karan"],
  credits_expiring_v2: ["Rohit", "2 service visits", "31 Dec 2026"],
  address_not_served_v3: ["Rohit", "400050"],
  deletion_rejected_v1: ["Rohit", "a visit of yours is booked for tomorrow."],
  fit_aftercare_v4: ["Rohit", "https://maneman.in/guides/looking-after-a-hair-patch"],
  consultation_soon_v1: withVisit({ 2: "demo", 3: "today", 4: "4–4:30 pm" }),
  visit_reminder_questions_v1: withVisit({ 2: "demo" }),
  hair_questions_v1: ["Rohit"],
  fit_nudge_v1: ["Rohit"],
  fit_last_nudge_v1: ["Rohit"],
  review_request_v1: ["Rohit", "https://g.page/r/review"],
  referral_nudge_v1: ["Rohit"],
  cohort_consultation_v1: ["Rohit", "https://maneman.in/book"],
  cohort_app_v1: ["Rohit"],
  tryon_result_v2: ["Rohit", "https://maneman.in/book"],
  launch_alert_v2: ["Rohit", "Bandra, Mumbai", "https://maneman.in/book"],
  cohort_consultation_v2: ["Rohit", "https://maneman.in/book"],
  own_patch_welcome_v1: ["Rohit", "https://maneman.in/book"],
  own_patch_nudge_v1: ["Rohit", "https://maneman.in/book"],
  own_patch_care_v1: ["Rohit", "https://maneman.in/guides/looking-after-a-hair-patch"],
  own_patch_care_v2: ["Rohit", "https://maneman.in/guides/looking-after-a-hair-patch"],
  // The link is for the button of words ops gave the look; its own text has none.
  tryon_result_v3: ["Rohit", "https://maneman.in/book"],
  address_not_served_v4: ["Rohit", "400050"],
};

const named = (changes: Record<number, string>): readonly string[] =>
  VISIT_NAMES.map((name, index) => changes[index + 1] ?? name);
const PAY_LINK_NAMES = ["first name", "amount", "what it pays for", "pay by", "link"] as const;
const AREA_NAMES = ["first name", "area", "link"] as const;

/** What ops call each param of a message whose are not a visit's; one with no more than a first name takes those. */
const NAMES: Partial<Record<TemplateName, readonly string[]>> = {
  login_code_v1: ["code"],
  tryon_result_v1: ["first name", "link"],
  tryon_result_v2: ["first name", "link"],
  tryon_result_v3: ["first name", "link"],
  waitlist_listed_v1: AREA_NAMES,
  waitlist_listed_alert_v1: AREA_NAMES,
  launch_alert_v1: AREA_NAMES,
  launch_alert_v2: AREA_NAMES,
  address_not_served_v3: ["first name", "pincode"],
  address_not_served_v4: ["first name", "pincode"],
  link_paid_v1: named({ 2: "hair patch" }),
  fit_refunded_v1: named({ 2: "hair patch" }),
  custom_order_paid_v1: named({ 2: "order number" }),
  custom_order_refunded_v1: named({ 2: "order number" }),
  payment_link_v1: PAY_LINK_NAMES,
  advance_link_v1: PAY_LINK_NAMES,
  move_proposed_v1: ["first name", "visit", "day", "new day", "arrival time", "technician"],
  friend_fitted_v2: REFERRAL_NAMES,
  friend_fitted_each_v1: REFERRAL_NAMES,
  friend_fitted_yours_v1: REFERRAL_NAMES,
  friend_fitted_thanks_v1: REFERRAL_NAMES,
  friend_credited_v2: ["first name", "visits", "use by"],
  referral_rejected_referrer_v1: REFERRAL_NAMES,
  credits_expiring_v2: ["first name", "visits", "use by"],
  deletion_rejected_v1: ["first name", "reason"],
  fit_aftercare_v4: ["first name", "link"],
  own_patch_care_v1: ["first name", "link"],
  own_patch_care_v2: ["first name", "link"],
};

/** A visit's params in Hindi. */
const hindiVisitOf = (type: VisitType): readonly string[] =>
  hindiParams({
    params: VISIT,
    hindi: hindiVisitParams({
      type,
      oneVisit: false,
      date: "2026-09-24",
      hours: { start: "11:30", end: "12:00" },
    }),
  });
const HINDI_VISIT = hindiVisitOf("service");
const HINDI_DEMO = hindiVisitOf("consultation");

/** The order's number and its sum are the English's. */
const HINDI_CUSTOM_ORDER = HINDI_VISIT.map((value, index) =>
  index === 1 || index === 5 ? (CUSTOM_ORDER[index] ?? value) : value,
);

/** A hair patch's receipt or refund: its name and its sum are the English's. */
const HINDI_HAIR_PATCH = HINDI_VISIT.with(1, "Mane Man Essential हेयर पैच").with(5, "Rs. 25,000");

const HINDI_REFERRAL = ["Rohit", "Karan", "3 सर्विस विज़िट", "31 दिसंबर 2026", "3 सर्विस विज़िट"] as const;

/** A payment link says what it pays for as it was when the link was made, in English. */
const hindiPayLink = (amount: string, what: string): readonly string[] =>
  payLink(amount, what).map((value, index) => (index === 3 ? "गुरु 24 सितंबर, शाम 6" : value));

/** Each Hindi template's samples that differ from the English, where its params are not a service visit's. */
const HINDI_SAMPLES: Partial<Record<TemplateName, readonly string[]>> = {
  consultation_booked_v1: HINDI_DEMO,
  consultation_booked_v2: HINDI_DEMO,
  consultation_booked_v3: HINDI_DEMO,
  consultation_exists_v2: HINDI_DEMO,
  consultation_soon_v1: HINDI_DEMO,
  visit_reminder_questions_v1: HINDI_DEMO,
  link_paid_v1: HINDI_HAIR_PATCH,
  fit_refunded_v1: HINDI_HAIR_PATCH,
  payment_link_v1: hindiPayLink("Rs. 2,000", "service visit"),
  advance_link_v1: hindiPayLink("Rs. 5,000", "Essential fit"),
  friend_fitted_v2: HINDI_REFERRAL,
  friend_fitted_each_v1: HINDI_REFERRAL,
  friend_fitted_yours_v1: HINDI_REFERRAL,
  friend_fitted_thanks_v1: HINDI_REFERRAL,
  friend_credited_v2: ["Karan", "3 सर्विस विज़िट", "31 दिसंबर 2026"],
  credits_expiring_v2: ["Rohit", "2 सर्विस विज़िट", "31 दिसंबर 2026"],
  move_proposed_v1: ["Rohit", "डेमो", "गुरु 24 सितंबर", "शुक्र 25 सितंबर", "सुबह 11:30 से दोपहर 12", "आपके टेक्नीशियन"],
  waitlist_listed_v1: ["Rohit", "फ़रीदाबाद"],
  waitlist_listed_alert_v1: ["Rohit", "फ़रीदाबाद"],
  launch_alert_v1: ["Rohit", "फ़रीदाबाद", "https://maneman.in/book"],
  launch_alert_v2: ["Rohit", "फ़रीदाबाद", "https://maneman.in/book"],
  custom_order_paid_v1: HINDI_CUSTOM_ORDER,
  custom_order_refunded_v1: HINDI_CUSTOM_ORDER,
};

/** The template's samples, in our params' order: in Hindi the English ones, where they are names, sums and links. */
export const samplesOf = (name: TemplateName, language: ChatLanguage): readonly string[] =>
  language === "hi" ? (HINDI_SAMPLES[name] ?? SAMPLES[name] ?? HINDI_VISIT) : (SAMPLES[name] ?? VISIT);

const LINK = "https://maneman.in/book";
/** What the details of a message ops wrote might say, and what ops call them, by their numbers (OWN_DETAILS). */
const OWN_SAMPLES = { en: ["Rohit", "Thu 24 Sep", LINK], hi: ["Rohit", "गुरु 24 सितंबर", LINK] } as const;
const OWN_NAMES = Object.keys(OWN_DETAILS).map((name) => name.replaceAll("_", " "));

/** The samples of a message's words, as the version of it in force has them. */
export const wordedSamplesOf = (message: WordedMessage, language: ChatLanguage): readonly string[] =>
  isOwnMessage(message) ? OWN_SAMPLES[language] : samplesOf(inForce(message), language);

/** A detail a message's words say, by its number in them: what ops call it, and what it might say in each language. */
export interface Detail {
  readonly number: number;
  readonly name: string;
  readonly en: string;
  readonly hi: string;
}

/** The details a message's texts say, in order. A login code's words are WhatsApp's, and name none. */
export function detailsOf(
  message: WordedMessage,
  texts: readonly (Pick<TemplateForm, "body" | "takes"> | null)[],
): Detail[] {
  const numbers = new Set(texts.flatMap((text) => (text === null || text.body === "" ? [] : text.takes)));
  const names = isOwnMessage(message) ? OWN_NAMES : (NAMES[inForce(message)] ?? VISIT_NAMES);
  const [en, hi] = [wordedSamplesOf(message, "en"), wordedSamplesOf(message, "hi")];
  return [...numbers]
    .sort((one, other) => one - other)
    .map((number) => ({
      number,
      name: names[number - 1] ?? "",
      en: en[number - 1] ?? "",
      hi: hi[number - 1] ?? "",
    }));
}
