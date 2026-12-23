// What a refund made before it was kept gave back (docs/decisions/0434-task-exits.md). Every ID and sum is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_refund_gave_back.sql");
const BEFORE = "2026-12-01T06:30:00.000Z";

it("marks a dispute's refund, and leaves every other one to be told or to count as before", () => {
  const db = databaseBefore(THIS);
  // Only what the migration reads: the visits the no-shows' debts name are not made.
  db.exec("PRAGMA foreign_keys = OFF");
  db.prepare(
    `INSERT INTO payments (id, razorpay_order_id, razorpay_payment_id, amount, refunded_amount, currency, status,
       created_at, updated_at)
     VALUES ('p-1', 'order_1', 'pay_1', 500000, 0, 'INR', 'captured', ?1, ?1)`,
  ).run(BEFORE);
  const refund = db.prepare(
    `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, speed, created_at, updated_at)
     VALUES (?1, 'p-1', 'rfnd_' || ?1, 25000, ?2, 'normal', '${BEFORE}', '${BEFORE}')`,
  );
  const owed = db.prepare(
    `INSERT INTO no_show_refunds (id, appointment_id, why, amount, created_at, razorpay_refund_id)
     VALUES (?1, 'visit-' || ?1, ?2, 25000, '${BEFORE}', ?3)`,
  );
  refund.run("r-1-dispute", "processed");
  refund.run("r-2-dispute-failed", "failed");
  refund.run("r-3-charged", "processed");
  refund.run("r-4-waived", "processed");
  refund.run("r-5-by-ops", "processed");
  owed.run("n-1", "refunded on dispute", "rfnd_r-1-dispute");
  owed.run("n-2", "refunded on dispute", "rfnd_r-2-dispute-failed");
  owed.run("n-3", "charged", "rfnd_r-3-charged");
  owed.run("n-4", "waived", "rfnd_r-4-waived");
  // Not asked for yet, so it names no refund: it must not mark any.
  owed.run("n-5", "refunded on dispute", null);
  apply(db, THIS);

  const marked = db.prepare("SELECT id, gave_back FROM refunds ORDER BY id").all();
  expect(marked.map((row) => ({ ...row }))).toEqual([
    { id: "r-1-dispute", gave_back: "dispute" },
    { id: "r-2-dispute-failed", gave_back: "dispute" },
    { id: "r-3-charged", gave_back: null },
    { id: "r-4-waived", gave_back: null },
    { id: "r-5-by-ops", gave_back: null },
  ]);
});
