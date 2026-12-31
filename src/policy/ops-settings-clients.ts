// The settings of payment links, a visit's messages and moves, free visits, referrals, the try-on and the WhatsApp menu,
// in the Rules table of ./ops-settings.ts.

import { LIBRARY_CHECK_DAYS } from "./library.ts";
import { MINUTE_OF_DAY } from "../config/setting-units.ts";
import { AD_LIMIT_KEYS, AD_LIMITS } from "./ad-limits.ts";
import { CALL_TIMES, CALL_TIMES_KEYS, callTimesConflicts } from "./calls.ts";
import { ARRIVAL_NOTICE_MIN } from "./check-in.ts";
import { CREDIT_REMINDER_DAYS, CREDIT_REMINDER_KEYS, creditReminderConflicts } from "./credit-reminders.ts";
import { PATCH_RULE, PATCH_RULE_KEYS } from "./current-patch.ts";
import { CHECK_IN_DAYS, CHECK_IN_DAYS_AT_MOST, CHECK_IN_KEYS, checkInConflicts } from "./follow-ups.ts";
import { COHORT_MESSAGE_DAYS } from "./cohort-messages.ts";
import { MOVE_PROPOSAL_HOURS } from "./dispatch.ts";
import { GUARANTEE_DAYS } from "./fit-guarantee.ts";
import { LEAD_RULE_KEYS, LEAD_RULES } from "./leads.ts";
import { OWN_PATCH_NUDGE_DAYS, OWN_PATCH_NUDGE_DAYS_AT_MOST } from "./own-patch.ts";
import { PERSON_LIMIT_KEYS, PERSON_LIMITS } from "./person-limits.ts";
import { PROMOTION_TIMES } from "./promotion-times.ts";
import { RATING_KEYS, RATINGS } from "./ratings.ts";
import { REFERRAL_MONTHLY_CAP } from "./fraud-holds.ts";
import type { OpsSetting } from "./ops-settings.ts";
import { PAYMENT_LINK_KEYS, PAYMENT_LINKS } from "./pay-by-link.ts";
import { TECHNICIAN_WORDS } from "./technician-words.ts";
import { LOOK_PER_NUMBER_DAYS } from "./tryon-delivery.ts";
import { WHATSAPP_MENU, WHATSAPP_MENU_CHOICES, WHATSAPP_MENU_KEYS } from "./whatsapp-menu.ts";

export const CLIENT_SETTINGS = [
  {
    // A paid visit booked from the console, a custom order's link, and a one visit's, which closes at the end of a day
    // in India (ADR 0105).
    name: "payment_links",
    title: "Payment links",
    note: "How long a console booking's link holds its time, how close to the visit it closes, how long a custom order's link takes payment, how many days after the visit a one visit can be paid, and the share of the fit price an advance asks for and how long its link takes payment.",
    unit: "hours",
    min: 0,
    max: 168,
    keys: PAYMENT_LINK_KEYS,
    bounds: {
      holds_hours: { min: 1, max: 72 },
      closes_before_hours: { min: 0, max: 24 },
      pay_within_days: { min: 1, max: 30, unit: "days" },
      one_visit_days: { min: 0, max: 30, unit: "days" },
      advance_percent: { min: 1, max: 100, unit: "per cent" },
      advance_hours: { min: 1, max: 168 },
    },
    fallback: PAYMENT_LINKS,
  },
  {
    name: "arrival_notice_min",
    title: "Arrival message",
    note: "How long after a technician arrives the client can still be told on WhatsApp. A check-in that reaches us later sends nothing.",
    unit: "minutes",
    min: 1,
    max: 60,
    keys: null,
    fallback: ARRIVAL_NOTICE_MIN,
  },
  {
    // docs/decisions/0115-a-move-to-another-day-waits-for-the-client.md.
    name: "move_proposal_hours",
    title: "Move proposals",
    note: "How long a move to another day waits for the client to confirm, or until the visit if that is sooner.",
    unit: "hours",
    min: 1,
    max: 168,
    keys: null,
    fallback: MOVE_PROPOSAL_HOURS,
  },
  {
    // docs/decisions/0256-fit-guarantee-setting.md: the terms state the guarantee in these days.
    name: "guarantee_days",
    title: "Fit guarantee",
    note: "Days after a first fit in which a client may ask for a refit or a refund. The terms say the same.",
    unit: "days",
    min: 1,
    max: 90,
    keys: null,
    fallback: GUARANTEE_DAYS,
  },
  {
    // docs/decisions/0260-ratings.md.
    name: "ratings",
    title: "Ratings",
    note: "Stars under which Care call the client; the days a technician's average covers, and the fewest ratings it shows from; and the days after a visit a client may rate it.",
    unit: "days",
    min: 1,
    max: 365,
    keys: RATING_KEYS,
    bounds: {
      low_below: { min: 2, max: 5, unit: "stars" },
      average_days: { min: 7, max: 365 },
      shown_from: { min: 1, max: 50, unit: "ratings" },
      rate_within_days: { min: 1, max: 90 },
    },
    fallback: RATINGS,
  },
  {
    // When the flows' calls are placed (src/domain/calls/calls.ts).
    name: "call_hours",
    title: "Call hours",
    note: "The times the assistant's calls are placed between, from 9 am to 9 pm at the widest.",
    unit: MINUTE_OF_DAY,
    min: CALL_TIMES.opens,
    max: CALL_TIMES.closes,
    keys: CALL_TIMES_KEYS,
    fallback: CALL_TIMES,
    conflicts: (value) => callTimesConflicts(value),
  },
  {
    name: "promotion_hours",
    title: "Promotional message hours",
    note: "The times the flows' promotional messages go between, from 9 am to 9 pm at the widest. One due outside them waits for the next opening.",
    unit: MINUTE_OF_DAY,
    min: PROMOTION_TIMES.opens,
    max: PROMOTION_TIMES.closes,
    keys: CALL_TIMES_KEYS,
    fallback: PROMOTION_TIMES,
    conflicts: (value) => callTimesConflicts(value),
  },
  {
    name: "person_limits",
    title: "Limits for one person",
    note: "Conversations by phone, calls not answered and promotional messages one person has in a day, across every flow.",
    unit: "a day",
    min: 1,
    max: 5,
    keys: PERSON_LIMIT_KEYS,
    fallback: PERSON_LIMITS,
  },
  {
    // docs/decisions/0145-technician-presets.md.
    name: "technician_words",
    title: "Messages from a technician",
    note: "How many times a technician can message a client about one visit. Past that, the message isn’t sent.",
    unit: "a visit",
    min: 3,
    max: 30,
    keys: null,
    fallback: TECHNICIAN_WORDS,
  },
  {
    name: "credit_reminder_days",
    title: "Free visit reminders",
    note: "Days before free service visits run out that the client is reminded, first and last.",
    unit: "days",
    min: 1,
    max: 90,
    keys: CREDIT_REMINDER_KEYS,
    bounds: {
      first: { min: 2, max: 90 },
      last: { min: 1, max: 60 },
    },
    fallback: CREDIT_REMINDER_DAYS,
    conflicts: (value) => creditReminderConflicts(value),
  },
  {
    // What follows a fit or a replacement on WhatsApp (src/domain/visits/follow-ups.ts).
    name: "check_in_days",
    title: "Follow-ups after a fit",
    note: "Days after a fit or a replacement that the client is asked how it is, first and second.",
    unit: "days",
    min: 1,
    max: CHECK_IN_DAYS_AT_MOST,
    keys: CHECK_IN_KEYS,
    bounds: {
      first: { min: 1, max: 14 },
      second: { min: 2, max: CHECK_IN_DAYS_AT_MOST },
    },
    fallback: CHECK_IN_DAYS,
    conflicts: (value) => checkInConflicts(value),
  },
  {
    // A patch we did not supply (docs/decisions/0407-the-patch-they-wear.md).
    name: "patch_wear",
    title: "Hair patches from elsewhere",
    note: "How many months each type is worn, which gives the month one ends, and how many days before it Care call. A hair patch already recorded keeps its month.",
    unit: "months",
    min: 1,
    max: 90,
    keys: PATCH_RULE_KEYS,
    bounds: {
      mono: { min: 1, max: 24 },
      french_lace: { min: 1, max: 24 },
      silk: { min: 1, max: 24 },
      skin: { min: 1, max: 24 },
      other: { min: 1, max: 24 },
      call_days: { min: 1, max: 90, unit: "days" },
    },
    fallback: PATCH_RULE,
  },
  {
    // docs/decisions/0425-clients-who-wear-their-own-hair-patch.md.
    name: "own_patch_nudge_days",
    title: "Own hair patch nudge",
    note: "Days after the welcome to someone who wears another brand's hair patch that they are asked once more to book its service, if nothing is booked.",
    unit: "days",
    min: 1,
    max: OWN_PATCH_NUDGE_DAYS_AT_MOST,
    keys: null,
    fallback: OWN_PATCH_NUDGE_DAYS,
  },
  {
    name: "referral_monthly_cap",
    title: "Hold referral rewards above",
    note: "Fits a referrer may have rewarded in a month before the next is held for your review.",
    unit: "fits a month",
    min: 1,
    max: 100,
    keys: null,
    fallback: REFERRAL_MONTHLY_CAP,
  },
  {
    // docs/decisions/0104-the-try-ons-look-on-whatsapp-only.md.
    name: "tryon_look_days",
    title: "One try-on look per number every",
    note: "Days before the same WhatsApp number can have another try-on look.",
    unit: "days",
    min: 1,
    max: 365,
    keys: null,
    fallback: LOOK_PER_NUMBER_DAYS,
  },
  {
    // docs/decisions/0367-messaging-a-cohort.md.
    name: "cohort_message_days",
    title: "Same cohort message again after",
    note: "Days before a client can be sent the same cohort message again, whichever cohort it goes to.",
    unit: "days",
    min: 1,
    max: 365,
    keys: null,
    fallback: COHORT_MESSAGE_DAYS,
  },
  {
    // docs/decisions/0454-the-call-library.md.
    name: "library_check_days",
    title: "Library files checked every",
    note: "Days after a file in the call library was last checked that it is marked as due a check.",
    unit: "days",
    min: 7,
    max: 365,
    keys: null,
    fallback: LIBRARY_CHECK_DAYS,
  },
  {
    // docs/decisions/0413-leads-for-growth.md.
    name: "lead_follow_up",
    title: "Following up leads",
    note: "How soon a new lead is called, in working hours, and after how many unanswered calls the console offers Mark lost.",
    unit: "minutes",
    min: 1,
    max: 1440,
    keys: LEAD_RULE_KEYS,
    bounds: {
      first_contact: { min: 5, max: 720, unit: "minutes" },
      tries: { min: 1, max: 20, unit: "calls" },
    },
    fallback: LEAD_RULES,
  },
  {
    // docs/decisions/0426-the-marketing-page.md.
    name: "ad_limits",
    title: "Ads held back",
    note: "When the Marketing page marks a campaign or an ad as held back: searches missed for budget or for rank, how often each person saw an ad, a weak opening, and few who clicked arriving.",
    unit: "per cent",
    min: 0,
    max: 100,
    keys: AD_LIMIT_KEYS,
    bounds: {
      budget_lost: { min: 1, max: 100, unit: "per cent" },
      rank_lost: { min: 1, max: 100, unit: "per cent" },
      seen_often: { min: 1, max: 20, unit: "times" },
      weak_opening: { min: 1, max: 100, unit: "per cent" },
      few_arrive: { min: 1, max: 100, unit: "per cent" },
    },
    fallback: AD_LIMITS,
  },
  {
    // docs/decisions/0375-the-whatsapp-menu.md.
    name: "whatsapp_menu",
    title: "WhatsApp menu",
    note: "Whether someone new who writes to us on WhatsApp gets the menu, in English or Hindi. Someone with a visit booked or done never does.",
    keys: WHATSAPP_MENU_KEYS,
    choices: { new_people: WHATSAPP_MENU_CHOICES },
    fallback: WHATSAPP_MENU,
  },
] as const satisfies readonly OpsSetting[];
