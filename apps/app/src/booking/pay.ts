// Paying for a hold through Razorpay Checkout, from the booking sheet.

import type { Booking, Hold } from "../api.ts";
import { booking } from "../content.ts";
import { loadCheckout, pay, type Paid } from "./checkout.ts";

/** A hold that costs the client nothing now: a free visit, or one a credit covers. Checkout never opens for it. */
export const paysNothing = (hold: Hold): boolean => hold.price.amount === 0 || hold.credit !== null;

/**
 * A sheet opened with showModal() sits in the browser's top layer and makes the rest of the page inert, so Checkout's
 * own window would be drawn under it and take no taps. The sheet therefore closes while Checkout is up, and rises
 * again with the answer; `stepAside` keeps that close from letting the hold go. Checkout's script is waited for first,
 * with the sheet still up and busy, so a script that never comes ends on the sheet's own payment-failed step.
 */
export async function throughCheckout(
  dialog: HTMLDialogElement | null,
  stepAside: (isAside: boolean) => void,
  checkout: NonNullable<Booking["checkout"]>,
  payBy: string,
): Promise<Paid> {
  const ready = await loadCheckout().then(
    () => true,
    () => false,
  );
  if (!ready) return "failed";
  stepAside(true);
  dialog?.close();
  const outcome = await pay(checkout, payBy).catch(() => "failed" as const);
  dialog?.showModal();
  stepAside(false);
  return outcome;
}

/** What the wait for the booking says: a payment is being confirmed only where one was made. */
export const confirmingTitle = (hold: Hold): string =>
  paysNothing(hold) ? booking.confirming.free : booking.confirming.paid;
