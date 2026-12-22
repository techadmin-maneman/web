// A payment Razorpay captured: Rs 30,000 by UPI, now, unless the test says otherwise; a refund of Rs 1,000 asked of
// one; a one visit's link to pay by, Rs 32,000 for a first fit, made and texted now and unpaid; and an advance of
// Rs 6,000, a fifth of a Rs 30,000 fit, paid now.

import { AT, nextSerial, writeRow, type RowOf } from "./rows.ts";

export const aPayment = (row: RowOf<"payments"> = {}) =>
  writeRow(
    "payments",
    {
      id: crypto.randomUUID(),
      razorpay_payment_id: `pay_test${String(nextSerial()).padStart(8, "0")}`,
      amount: 3_000_000,
      currency: "INR",
      method: "upi",
      status: "captured",
      captured_at: AT,
      created_at: AT,
      updated_at: AT,
    },
    row,
  );

export const aRefund = (row: RowOf<"refunds"> & { readonly payment_id: string }) =>
  writeRow(
    "refunds",
    {
      id: crypto.randomUUID(),
      razorpay_refund_id: `rfnd_test${String(nextSerial()).padStart(8, "0")}`,
      amount: 100_000,
      status: "created",
      created_at: AT,
      updated_at: AT,
    },
    row,
  );

/** A visit's own link, by `appointment_id`, or an add-on's, by `add_on_appointment_id` and `add_on`. */
export const aPaymentLink = (
  row: RowOf<"payment_links"> &
    ({ readonly appointment_id: string } | { readonly add_on_appointment_id: string; readonly add_on: string }),
) =>
  writeRow(
    "payment_links",
    {
      id: crypto.randomUUID(),
      tier: "natural",
      amount: 3_200_000,
      amount_ex_gst: 3_200_000,
      gst_percent: 0,
      short_url: "https://rzp.io/i/test",
      sent_at: AT,
      created_at: AT,
      updated_at: AT,
    },
    row,
  );

/** An advance link paid now, and the client's payment of kind 'advance' that paid it, as `paid` says otherwise. */
export async function anAdvance(
  row: RowOf<"advance_links"> & { readonly person_id: string },
  paid: RowOf<"payments"> = {},
) {
  const advance = await writeRow(
    "advance_links",
    {
      id: crypto.randomUUID(),
      tier: "natural",
      price: 3_000_000,
      share_percent: 20,
      amount: 600_000,
      amount_ex_gst: 508_475,
      gst_percent: 18,
      razorpay_payment_id: `pay_test${String(nextSerial()).padStart(8, "0")}`,
      closes_at: AT,
      paid_at: AT,
      sent_by: "ops@localhost",
      created_at: AT,
      updated_at: AT,
    },
    row,
  );
  const payment = await aPayment({
    person_id: row.person_id,
    razorpay_payment_id: advance.razorpay_payment_id ?? "",
    amount: advance.amount ?? 0,
    kind: "advance",
    advance_link_id: advance.id ?? null,
    amount_ex_gst: advance.amount_ex_gst ?? null,
    gst_percent: advance.gst_percent ?? null,
    ...paid,
  });
  return { advance, payment };
}
