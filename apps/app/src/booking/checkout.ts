// Razorpay Checkout (docs/decisions/0045-self-serve-booking.md): its script,
// loaded as the pay step opens, and its payment window, opened on the order
// our API made. Checkout tells the page whether the client paid; the booking
// itself waits for Razorpay's webhook, which the page then polls for.

import { cssToken } from "@maneman/ui/cssToken";
import type { Booking } from "../api.ts";
import { secondsUntil } from "@maneman/web-kit/clock";
import { reportClientError } from "@maneman/web-kit/client-errors";
import { usage } from "../lib/usage.ts";

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";
/**
 * How long the script may take before the payment counts as failed:
 * a script that never arrives would otherwise hold the sheet busy for ever.
 */
const PATIENCE_MS = 15_000;
/** How long Checkout has to close itself at its timeout before the sheet takes it as closed. */
const CLOSING_MS = 10_000;
/** How long Checkout stays open with no hold to end it, as a fit's: as long as a booking's hold gives. */
const SECONDS_TO_PAY = 720;
/** The brand mark at the head of Checkout, which the build draws (CHECKOUT_MARK, packages/web-kit/pwa.ts). */
const BRAND_MARK = "/checkout-mark.png";

interface RazorpayWindow {
  open(): void;
  on(event: "payment.failed", handler: () => void): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: object) => RazorpayWindow;
  }
}

let loading: Promise<void> | null = null;

/** Loads Checkout's script once; a load that fails or takes too long is tried afresh the next time. */
export function loadCheckout(): Promise<void> {
  if (window.Razorpay !== undefined) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    // No payment can be made while it fails, so mm-api hears of each, and tells ops once several come.
    const fail = (why: "timed out" | "script error") => () => {
      window.clearTimeout(giveUp);
      script.remove();
      loading = null;
      reportClientError({ kind: "checkout_unavailable", message: `Checkout did not load: ${why}`, source: SCRIPT });
      reject(new Error("Checkout did not load"));
    };
    const giveUp = window.setTimeout(fail("timed out"), PATIENCE_MS);
    script.src = SCRIPT;
    script.onload = () => {
      window.clearTimeout(giveUp);
      resolve();
    };
    script.onerror = fail("script error");
    document.head.append(script);
  });
  return loading;
}

export type Paid = "paid" | "failed" | "dismissed";

/**
 * Opens Checkout on the order, where the client picks how to pay, until `payBy`: the hold's last moment for a payment
 * to count as in time, by the API's clock; with none, as a fit's (docs/decisions/0358-the-fit-is-paid-before-it-starts.md),
 * for SECONDS_TO_PAY. Its script must have loaded. Checkout honours a method chosen beforehand only when it is
 * also given the client's e-mail, which the app does not have, so the app chooses none.
 */
function openCheckout(checkout: NonNullable<Booking["checkout"]>, payBy: string | null): Promise<Paid> {
  const Razorpay = window.Razorpay;
  if (Razorpay === undefined) {
    // The script came, and what came was not Checkout: a captive portal's page, or a file cut short.
    reportClientError({
      kind: "checkout_unavailable",
      message: "Checkout did not load: Razorpay missing",
      source: SCRIPT,
    });
    return Promise.resolve("failed");
  }
  const secondsToPay = payBy === null ? SECONDS_TO_PAY : Math.max(1, secondsUntil(Date.parse(payBy)));
  return new Promise<Paid>((resolve) => {
    const giveUp = window.setTimeout(
      () => {
        resolve("dismissed");
      },
      secondsToPay * 1000 + CLOSING_MS,
    );
    const answer = (outcome: Paid) => {
      window.clearTimeout(giveUp);
      resolve(outcome);
    };
    const razorpay = new Razorpay({
      key: checkout.key_id,
      order_id: checkout.order_id,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      prefill: checkout.prefill,
      // The brand's ink, for Checkout's own buttons.
      theme: { color: cssToken("--ink") },
      image: new URL(BRAND_MARK, window.location.origin).href,
      // A failure comes back to the app's own screen, not Checkout's retry.
      retry: { enabled: false },
      // No payment is taken once it would be too late to keep the hold.
      timeout: secondsToPay,
      handler: () => {
        answer("paid");
      },
      modal: {
        ondismiss: () => {
          answer("dismissed");
        },
      },
    });
    razorpay.on("payment.failed", () => {
      answer("failed");
    });
    razorpay.open();
  });
}

/** Checkout opened, as openCheckout does, and counted: opened, then paid or failed. A client who closes it is not. */
export async function pay(checkout: NonNullable<Booking["checkout"]>, payBy: string | null): Promise<Paid> {
  usage({ name: "payment_started" });
  const outcome = await openCheckout(checkout, payBy).catch(() => "failed" as const);
  if (outcome !== "dismissed") usage({ name: outcome === "paid" ? "payment_made" : "payment_failed" });
  return outcome;
}
