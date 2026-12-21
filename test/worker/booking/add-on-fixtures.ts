// Two add-ons with a price and minutes, for the tests of booking with them (docs/decisions/0430-add-ons.md): dye, the
// seeded one, at Rs. 800 and 30 minutes, and a second, "Scalp care", at Rs. 500 and 20 minutes, each with 5% GST in its
// price and with every kind of visit, priced from before the suite's day. Every name and number here is made up.

import { env } from "cloudflare:workers";
import type { StubPayments } from "../../../src/providers/payments/stub.ts";
import { deliverRazorpay, fakeDependencies } from "../helpers.ts";

export const DYE = {
  code: "dye",
  name: "Dye",
  minutes: 30,
  price: { amount: 80_000, amount_ex_gst: 76_190, gst_percent: 5 },
};
export const SCALP = {
  code: "scalp_care",
  name: "Scalp care",
  minutes: 20,
  price: { amount: 50_000, amount_ex_gst: 47_619, gst_percent: 5 },
};

/** Dye's price and minutes set, and Scalp care added after it with its own. */
export async function addOnsSet(at: Date): Promise<void> {
  const when = at.toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE add_ons SET minutes = 30 WHERE code = 'dye'"),
    env.DB.prepare(
      `INSERT INTO add_ons (code, name, minutes, created_at, updated_by, updated_at)
       VALUES ('scalp_care', 'Scalp care', 20, ?1, 'ops@localhost', ?1)`,
    ).bind(when),
    env.DB.prepare(
      `INSERT INTO add_on_visits (add_on, kind)
       VALUES ('scalp_care', 'first_fit'), ('scalp_care', 'service'), ('scalp_care', 'replacement')`,
    ),
    env.DB.prepare(
      `INSERT INTO price_book (item, tier, amount_ex_gst, gst_percent, valid_from)
       VALUES ('add_on:dye', 'standard', 76190, 5, '2026-01-01'), ('add_on:scalp_care', 'standard', 47619, 5, '2026-01-01')`,
    ),
  ]);
}

/** Razorpay's word that the add-on's own link on the visit is paid, by the payment named. */
export async function addOnLinkPaid(
  payments: StubPayments,
  paid: { readonly visit: string; readonly code: string; readonly payment: string },
): Promise<Response> {
  const link = await env.DB.prepare(
    `SELECT razorpay_link_id AS id, reference, amount FROM payment_links
     WHERE add_on_appointment_id = ?1 AND add_on = ?2`,
  )
    .bind(paid.visit, paid.code)
    .first<{ id: string; reference: string; amount: number }>();
  const amount = link?.amount ?? 0;
  const entity = { id: link?.id, reference_id: link?.reference, status: "paid", amount, amount_paid: amount };
  const payment = {
    ...{ id: paid.payment, entity: "payment", amount, currency: "INR", status: "captured" },
    ...{
      order_id: `order_${paid.payment}`,
      method: "upi",
      contact: "+919810000001",
      notes: [],
      created_at: 1790067435,
    },
  };
  const body = {
    ...{ entity: "event", event: "payment_link.paid", contains: ["payment_link", "order", "payment"] },
    payload: { payment_link: { entity }, payment: { entity: payment } },
  };
  return deliverRazorpay(body, { eventId: `evt-${paid.payment}`, deps: fakeDependencies({ payments }) });
}
