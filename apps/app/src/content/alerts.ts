// The alerts under the bell (design/client-redesign, the notifications screen; docs/decisions/0255-client-alerts-and-
// push.md): one beside each message we send the client, and each time a technician asks for their sign-off. An alert
// carries its kind, its visit and a technician's minutes, so each kind has its own words. It opens Home for the visit
// under way, the questions before one, else its visit where it has one, else the page its kind belongs to.

import { REFUND_TAKES } from "./payments.ts";
import { lengthWords } from "@maneman/web-kit/visit-length";
import { keptWhole } from "@maneman/web-kit/kept-whole";

/** An alert as GET /api/me/alerts answers it (the ClientAlert schema; a test holds the kinds to it). */
export interface ClientAlert {
  readonly id: string;
  readonly kind: string;
  readonly visit_id: string | null;
  readonly update: {
    readonly kind: "on_the_way" | "running_late" | "at_the_gate";
    readonly minutes: number | null;
  } | null;
  readonly at: string;
  readonly read: boolean;
}
type Alert = ClientAlert;

interface AlertWords {
  readonly title: string;
  /** What the title does not say, where there is anything. */
  readonly line?: string;
  /** Where it opens when it is about no visit. */
  readonly page: string;
}

const PAYMENTS = "/profile/payments";

export const ALERTS: Readonly<Record<string, AlertWords | undefined>> = {
  tryon_result: { title: "Your try-on is ready", page: "/photos" },
  consultation_confirmation: {
    title: "Demo booked",
    line: "Exact hour on WhatsApp the day before.",
    page: "/visits",
  },
  visit_reminder: { title: "Your visit is tomorrow", page: "/visits" },
  /** The reminder, while a question is left to answer: its WhatsApp message's words. */
  hair_questions: {
    title: "Your visit is tomorrow",
    line: "Answer a few questions.",
    page: "/questions",
  },
  payment_receipt: { title: "Payment received", page: PAYMENTS },
  nothing_to_pay: { title: "Nothing to pay", page: "/visits" },
  link_paid: { title: "Payment received", page: PAYMENTS },
  upi_received: { title: "UPI payment received", page: PAYMENTS },
  reschedule_confirmation: { title: "Your visit has moved", page: "/visits" },
  cancel_confirmation: { title: "Visit cancelled", line: "Any refund shows in Payments.", page: "/visits" },
  visit_cancelled: {
    title: "We had to cancel your visit",
    line: "We’ll message you to book another time.",
    page: "/visits",
  },
  visit_moved: { title: "We moved your visit", page: "/visits" },
  move_proposed: { title: "Can we move your visit?", page: "/visits" },
  arrival_notice: { title: "Your technician is at your door", line: "They’ll wait a few minutes.", page: "/" },
  no_show_decided: { title: "We’ve decided on your missed visit", page: "/visits" },
  no_show_dispute_ruled: { title: "Your dispute has an answer", page: "/visits" },
  booking_refunded: { title: "Refund started", line: `Banks take ${REFUND_TAKES}.`, page: PAYMENTS },
  fit_refunded: { title: "Refund started", line: `${REFUND_TAKES}.`, page: PAYMENTS },
  custom_order_paid: { title: "Payment received", page: PAYMENTS },
  custom_order_refunded: { title: "Your refund is on its way", page: PAYMENTS },
  next_service_reminder: { title: "Your next service is due", page: "/" },
  friend_fitted: {
    title: "Your friend was fitted",
    line: "Your free service visits are on their way.",
    page: "/rewards",
  },
  friend_credited: { title: "Free service visits added", line: "They’re applied when you book.", page: "/rewards" },
  referral_rejected: { title: "Free service visits not added", page: "/rewards" },
  credits_expiring: { title: "Free service visits ending soon", page: "/rewards" },
  launch_alert: { title: "We’re in your city", line: "Book a free demo.", page: "/" },
  deletion_rejected: { title: "We didn’t delete your account", page: "/profile/account" },
  concern_received: {
    title: "We have your concern",
    page: "/visits/issues",
  },
  concern_answered: { title: "Your concern has an answer", page: "/visits/issues" },
  recall_notice: {
    title: "We’re replacing your hair patch",
    line: "At no cost. We’ll call you to set a day.",
    page: "/",
  },
  consultation_follow_up: {
    title: "After your demo",
    line: "Book your first fit.",
    page: "/",
  },
  fit_aftercare: { title: "Caring for your hair patch", page: "/" },
  own_patch_care: { title: "Caring for your hair patch", page: "/" },
  first_check_in: {
    title: "How is your hair patch?",
    line: "Tell us if anything is off.",
    page: "/visits/issues/new",
  },
  second_check_in: {
    title: "How is your hair patch?",
    line: "Tell us if anything is off.",
    page: "/visits/issues/new",
  },
  sign_off_asked: {
    title: "Sign off your fit",
    page: "/",
  },
  fit_approval_asked: {
    title: "Approve your hair patch",
    line: "Pay before it’s fitted.",
    page: "/",
  },
  own_patch_asked: {
    title: "Your own hair patch",
    line: "Agree before we start.",
    page: "/",
  },
};

/** A technician's word, with the minutes they gave where they gave some. */
const UPDATES = {
  on_the_way: {
    title: "Your technician is on the way",
    line: (minutes: number | null) =>
      minutes === null ? undefined : keptWhole(`Arriving in about ${lengthWords(minutes)}.`),
  },
  running_late: {
    title: "Your technician is running late",
    line: (minutes: number | null) => (minutes === null ? undefined : keptWhole(`About ${lengthWords(minutes)} late.`)),
  },
  at_the_gate: { title: "Your technician is at the gate", line: () => undefined },
} as const;

/**
 * Open their own page, never their visit's: those about the visit under way, whose card on Home follows it and holds the
 * sign-off, and the questions before one.
 */
const ON_THEIR_PAGE: ReadonlySet<string> = new Set([
  "technician_update",
  "arrival_notice",
  "sign_off_asked",
  "fit_approval_asked",
  "own_patch_asked",
  "hair_questions",
]);

/** An alert's title, its line where it has one, and the page it opens. */
export function alertWords(alert: Alert): { title: string; line: string | undefined; to: string } {
  const visit = alert.visit_id === null || ON_THEIR_PAGE.has(alert.kind) ? null : `/visits/${alert.visit_id}`;
  if (alert.kind === "technician_update") {
    const update = UPDATES[alert.update?.kind ?? "on_the_way"];
    return { title: update.title, line: update.line(alert.update?.minutes ?? null), to: "/" };
  }
  // A kind newer than this build reads as the push does, and opens the inbox.
  const words: AlertWords = ALERTS[alert.kind] ?? {
    title: alerts.pushed.title,
    line: alerts.pushed.line,
    page: "/alerts",
  };
  return { title: words.title, line: words.line, to: visit ?? words.page };
}

export const alerts = {
  today: "Today",
  earlier: "Earlier",
  none: ["Nothing yet"] as const,
  /** Beneath the list, where the same updates' WhatsApp messages are chosen. */
  privacy: "Privacy and messages",
  unread: "New",
  /** A push whose alert could not be read, or was shown already. */
  pushed: { title: "Mane Man", line: "You have a new update." },
  /** This phone's notifications, on the inbox's head. */
  phone: {
    title: "Alerts on this phone",
    on: "On",
    off: "Off",
    blocked: "Turned off in this browser’s settings",
    failed: "That didn’t turn on. Try again.",
    turnOn: "Turn on",
  },
} as const;
