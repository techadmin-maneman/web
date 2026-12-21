// Two add-ons with a price and minutes, for the tests of booking with them (docs/decisions/0428-add-ons.md): dye, the
// seeded one, at Rs. 800 and 30 minutes, and a second, "Scalp care", at Rs. 500 and 20 minutes, each with 5% GST in its
// price and with every kind of visit, priced from before the suite's day. Every name and number here is made up.

import { env } from "cloudflare:workers";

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
