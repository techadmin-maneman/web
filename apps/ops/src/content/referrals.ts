// The referrals queue and table: a grant held for review, and every referrer.

import { quantity } from "@maneman/web-kit/figures";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";

export const referrals = {
  title: "Referrals",
  queue: {
    title: "Held for review",
    /** Beside the page's title: the grants waiting on a decision. */
    heldCount: (count: number) => keptWhole(`${quantity(count)} held for review`),
    /** The design writes "Rohit Malhotra → Vikram Sethi"; each name is a way to that client's page. */
    arrow: "→",
    /** How long the grant has waited, as the design writes it: "3 days held", "1 day held", "5 hours held". */
    held: (count: number, unit: "hour" | "day") =>
      keptWhole(count === 0 ? "Held under an hour" : `${String(count)} ${unit}${count === 1 ? "" : "s"} held`),
    /** The rule the grant met, in the order docs/prompts/phase2-backend.md states them. */
    signals: {
      shared_address: "Same address",
      shared_upi: "Same UPI handle",
      monthly_cap: "Monthly cap exceeded",
      // The board draws the other three rules, not this one.
      same_mobile: "Same mobile number",
      // An invite ops attached after the friend's first fit.
      attached_after_fit: "Attached after the first fit",
      // The friend did not sign off their fit.
      fit_not_signed: "Fit not signed off",
    },
    /** A held reward released at once; or kept held, with why, as the redesign draws them. */
    release: "Release",
    keepHeld: "Keep held",
    reason: {
      label: "Why keep it held",
      /** Beneath the box: keeping it held is the reward refused, for good, and both clients are told. */
      final: "This refuses the reward for good, and both clients are told.",
      confirm: "Keep it held",
    },
    /** The board draws no empty queue. */
    empty: "Nothing held for review.",
    deciding: "Saving…",
    errors: {
      not_permitted: NOT_PERMITTED,
      not_found: changed("Already decided."),
      // A consultation and fit is sold only once paid, so its grant waits, still held, for the payment.
      not_paid: "The friend hasn’t paid yet. Release it once they have.",
      offline: OFFLINE,
      unconfirmed: UNCONFIRMED,
      unknown: FAILED,
    },
  },
  table: {
    title: "All referrers",
    /** The board's columns, less "Sent", which nothing counts (docs/fidelity-method.md). */
    narrow: "Filter referrers",
    columns: {
      referrer: "Referrer",
      opens: "Opens",
      consults: "Consultations",
      fits: "Fits",
      granted: "Granted",
      redeemed: "Redeemed",
    },
    // The board draws no empty table.
    empty: "No referrers yet.",
    /** The table is read fifty referrers at a time, the busiest first. */
    more: "Show more",
    loading: "Loading…",
  },
} as const;
