// Migration 0302: a visit's payment links, its own and one per add-on added at it (docs/decisions/0430-add-ons.md),
// applied to a database that already holds a link. Every name and number is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_add_on_links.sql");
const AT = "2026-12-01T06:30:00.000Z";
const END = "2026-12-01T07:30:00.000Z";

it("keeps each link whole, and takes the visit's own as the deployed code writes it, and one per add-on", () => {
  const db = databaseBefore(THIS);
  db.exec(`INSERT INTO people (id, created_at, mobile_e164, name) VALUES ('p1', '${AT}', '+919810000001', 'A Client');
    INSERT INTO appointments (id, fsm_id, person_id, type, status, fsm_status, window_start, window_end, fsm_modified_at,
      synced_at) VALUES ('a1', 'ap-1', 'p1', 'service', 'dispatched', 'Dispatched', '${AT}', '${END}', '${AT}', '${AT}');
    INSERT INTO add_ons (code, name, created_at, updated_by, updated_at)
      VALUES ('scalp_care', 'Scalp care', '${AT}', 'ops', '${AT}');
    INSERT INTO payment_links (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, razorpay_link_id, short_url,
      sent_at, created_at, updated_at, reference, reference_year, reference_number, closes_at)
      VALUES ('l1', 'a1', 'standard', 210000, 200000, 5, 'plink_1', 'https://rzp.io/i/one', '${AT}', '${AT}', '${AT}',
        'MM-2026-0001', 2026, 1, '${AT}');`);
  apply(db, THIS);

  expect(db.prepare("SELECT * FROM payment_links").all()).toEqual([
    {
      id: "l1",
      appointment_id: "a1",
      add_on: null,
      add_on_appointment_id: null,
      tier: "standard",
      amount: 210000,
      amount_ex_gst: 200000,
      gst_percent: 5,
      razorpay_link_id: "plink_1",
      short_url: "https://rzp.io/i/one",
      sent_at: AT,
      refused_at: null,
      razorpay_payment_id: null,
      paid_at: null,
      created_at: AT,
      updated_at: AT,
      reference: "MM-2026-0001",
      reference_year: 2026,
      reference_number: 1,
      payment_checked_at: null,
      closes_at: AT,
      cancelled_at: null,
      razorpay_cancelled_at: null,
    },
  ]);

  const link = (id: string, addOn: string | null) =>
    db
      .prepare(
        `INSERT INTO payment_links (id, add_on_appointment_id, add_on, tier, amount, amount_ex_gst, gst_percent,
           created_at, updated_at) VALUES (?, 'a1', ?, 'standard', 84000, 80000, 5, ?, ?)`,
      )
      .run(id, addOn, AT, AT);
  link("l2", "dye");
  link("l3", "scalp_care");
  expect(() => link("l4", "dye")).toThrow(/UNIQUE/);
  expect(() => link("l5", null)).toThrow(/CHECK/);
  expect(() => link("l6", "no_such")).toThrow(/FOREIGN KEY/);
  // An add-on's link never names the visit as its own.
  const both = `INSERT INTO payment_links (id, appointment_id, add_on_appointment_id, add_on, tier, amount,
    amount_ex_gst, gst_percent, created_at, updated_at)
    VALUES ('l7', 'a1', 'a1', 'dye', 'standard', 84000, 80000, 5, ?, ?)`;
  expect(() => db.prepare(both).run(AT, AT)).toThrow(/CHECK/);

  // The visit's own link is written once, however often its close is sent, beside its add-ons' links: the upsert of
  // the code deployed before this migration, which names the visit alone, still finds its key.
  const own = () =>
    db
      .prepare(
        `INSERT INTO payment_links (id, appointment_id, tier, amount, amount_ex_gst, gst_percent, created_at, updated_at)
         SELECT ?, 'a1', 'standard', 210000, 200000, 5, ?, ? WHERE 1
         ON CONFLICT (appointment_id) DO NOTHING`,
      )
      .run(crypto.randomUUID(), AT, AT);
  own();
  own();
  expect(db.prepare("SELECT id, add_on FROM payment_links ORDER BY id").all()).toEqual([
    { id: "l1", add_on: null },
    { id: "l2", add_on: "dye" },
    { id: "l3", add_on: "scalp_care" },
  ]);
});
