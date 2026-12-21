// A payment made outside Razorpay: by UPI at a visit while online payment is off
// (docs/decisions/0209-paid-at-the-visit-by-upi.md), or a custom order's by UPI, bank transfer or cash
// (docs/decisions/0427-free-and-hand-recorded-custom-orders.md). Its Razorpay ID is its own reference under one of
// these marks, so Razorpay is never asked about it; a refund paid back from the bank is marked `manual:` too.

export const UPI_MARK = "upi:";
export const MANUAL_MARK = "manual:";

/** Whether a payment was made outside Razorpay, which Razorpay can neither read back nor refund. */
export const paidOutsideRazorpay = (razorpayPaymentId: string): boolean =>
  razorpayPaymentId.startsWith(UPI_MARK) || razorpayPaymentId.startsWith(MANUAL_MARK);

/** The reference a payment made outside Razorpay was recorded under, its mark taken off. */
export const referenceOutside = (razorpayPaymentId: string): string =>
  razorpayPaymentId.replace(/^(?:upi|manual):/, "");
