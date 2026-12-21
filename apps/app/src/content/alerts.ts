// The alerts under the bell (design/client-redesign, the notifications screen; docs/decisions/0255-client-alerts-and-
// push.md): one beside each message we send the client, and each time a technician asks for their sign-off. An alert
// carries its kind, its visit and a technician's minutes, so each kind has its own words. It opens Home for the visit
// under way, the questions before one, else its visit where it has one, else the page its kind belongs to.

import { REFUND_TAKES } from "./payments.ts";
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
  readonly line: string;
  /** Where it opens when it is about no visit. */
  readonly page: string;
}

const PAYMENTS = "/profile/payments";

export const ALERTS: Readonly<Record<string, AlertWords | undefined>> = {
  tryon_result: { title: "Your try-on is ready", line: "See the look on your own photo.", page: "/photos" },
  consultation_confirmation: {
    title: "Demo booked",
    line: "We confirm the exact hour on WhatsApp the day before.",
    page: "/visits",
  },
  visit_reminder: { title: "Your visit is tomorrow", line: "See when your technician arrives.", page: "/visits" },
  /** The reminder, while a question is left to answer: its WhatsApp message's words. */
  hair_questions: {
    title: "Your visit is tomorrow",
    line: "A few questions help your technician prepare.",
    page: "/questions",
  },
  payment_receipt: { title: "Payment received", line: "Your receipt is in Payments.", page: PAYMENTS },
  nothing_to_pay: { title: "Nothing to pay", line: "Your visit is covered.", page: "/visits" },
  link_paid: { title: "Payment received", line: "Thank you. Your receipt is in Payments.", page: PAYMENTS },
  upi_received: { title: "UPI payment received", line: "Your receipt is in Payments.", page: PAYMENTS },
  reschedule_confirmation: { title: "Your visit has moved", line: "The new time is on the visit.", page: "/visits" },
  cancel_confirmation: { title: "Visit cancelled", line: "Any refund shows in Payments.", page: "/visits" },
  visit_cancelled: {
    title: "We had to cancel your visit",
    line: "We’ll message you to book another time.",
    page: "/visits",
  },
  visit_moved: { title: "We moved your visit", line: "The new time is on the visit.", page: "/visits" },
  move_proposed: { title: "Can we move your visit?", line: "Accept the new time, or pick another.", page: "/visits" },
  arrival_notice: { title: "Your technician is at your door", line: "They’ll wait a few minutes.", page: "/" },
  no_show_decided: { title: "About the visit we missed", line: "See what happens next.", page: "/visits" },
  no_show_dispute_ruled: { title: "Your dispute has an answer", line: "See it on the visit.", page: "/visits" },
  booking_refunded: { title: "Refund started", line: `Banks take ${REFUND_TAKES}.`, page: PAYMENTS },
  fit_refunded: { title: "Refund started", line: `${REFUND_TAKES}.`, page: PAYMENTS },
  custom_order_paid: { title: "Payment received", line: "Your receipt is in Payments.", page: PAYMENTS },
  custom_order_refunded: { title: "Your refund is on its way", line: "It shows in Payments.", page: PAYMENTS },
  next_service_reminder: { title: "Your next service is due", line: "Book it when it suits you.", page: "/" },
  friend_fitted: {
    title: "Your friend was fitted",
    line: "Your free service visits are on their way.",
    page: "/rewards",
  },
  friend_credited: { title: "Free service visits added", line: "They’re applied when you book.", page: "/rewards" },
  referral_rejected: { title: "About your invite", line: "See Rewards for why.", page: "/rewards" },
  credits_expiring: { title: "Free service visits ending soon", line: "Use them before they end.", page: "/rewards" },
  launch_alert: { title: "We’re in your city", line: "Book a free demo.", page: "/" },
  deletion_rejected: { title: "About your deletion request", line: "See Account for why.", page: "/profile/account" },
  concern_received: {
    title: "We have your concern",
    line: "We’ll reply here and on WhatsApp.",
    page: "/visits/issues",
  },
  concern_answered: { title: "Your concern has an answer", line: "See it in your issues.", page: "/visits/issues" },
  recall_notice: {
    title: "We’re replacing your hair patch",
    line: "At no cost. We’ll call you to set a day.",
    page: "/",
  },
  consultation_follow_up: {
    title: "After your demo",
    line: "Book your first fit when you’re ready.",
    page: "/",
  },
  fit_aftercare: { title: "Caring for your hair patch", line: "What to do in the first days.", page: "/" },
  own_patch_care: { title: "Caring for your hair patch", line: "How to look after it.", page: "/" },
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
    line: "Check the fit, then sign off.",
    page: "/",
  },
  fit_approval_asked: {
    title: "Approve your hair patch",
    line: "Approve and pay before it’s fitted.",
    page: "/",
  },
  own_patch_asked: {
    title: "Your own hair patch",
    line: "Read one line and agree before we start.",
    page: "/",
  },
};

/** A technician's word, with the minutes they gave where they gave some. */
const UPDATES = {
  on_the_way: {
    title: "Your technician is on the way",
    line: (minutes: number | null) =>
      keptWhole(minutes === null ? "On the way to you." : `Arriving in about ${String(minutes)} minutes.`),
  },
  running_late: {
    title: "Your technician is running late",
    line: (minutes: number | null) =>
      keptWhole(
        minutes === null ? "Sorry for the wait." : `About ${String(minutes)} minutes late. Sorry for the wait.`,
      ),
  },
  at_the_gate: { title: "Your technician is at the gate", line: () => "At your door in a minute or two." },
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

/** An alert's title and line, and the page it opens. */
export function alertWords(alert: Alert): { title: string; line: string; to: string } {
  const visit = alert.visit_id === null || ON_THEIR_PAGE.has(alert.kind) ? null : `/visits/${alert.visit_id}`;
  if (alert.kind === "technician_update") {
    const update = UPDATES[alert.update?.kind ?? "on_the_way"];
    return { title: update.title, line: update.line(alert.update?.minutes ?? null), to: "/" };
  }
  // A kind newer than this build reads as the push does, and opens the inbox.
  const words = ALERTS[alert.kind] ?? { title: alerts.pushed.title, line: alerts.pushed.line, page: "/alerts" };
  return { title: words.title, line: words.line, to: visit ?? words.page };
}

export const alerts = {
  today: "Today",
  earlier: "Earlier",
  none: ["Nothing yet", "Updates on visits, issues and payments."] as const,
  /** Beneath the list, where the same updates' WhatsApp messages are chosen. */
  whatsapp: "Also on WhatsApp. Choose which in",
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
