// The refunds Finance were told of with their payment, before it was kept on the refund
// (docs/decisions/0428-where-books-stands-and-why.md). Every name and number is made up.

import { expect, it } from "vitest";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_refund_recorded_by_hand.sql");
const BEFORE = "2026-12-01T06:30:00.000Z";
const TOLD = "2026-12-02T06:30:00.000Z";
const AFTER = "2026-12-03T06:30:00.000Z";

it("marks a refund processed by the time its payment's task was raised, and none since or of a payment Books holds", () => {
  const db = databaseBefore(THIS);
  const payment = db.prepare(
    `INSERT INTO payments (id, razorpay_order_id, razorpay_payment_id, amount, refunded_amount, currency, status,
       created_at, updated_at)
     VALUES (?1, 'order_' || ?1, 'pay_' || ?1, 200000, 50000, 'INR', 'partially_refunded', '${BEFORE}', '${BEFORE}')`,
  );
  const refund = db.prepare(
    `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, speed, created_at, processed_at, updated_at)
     VALUES (?1, ?2, 'rfnd_' || ?1, 25000, ?3, 'normal', ?4, ?4, ?4)`,
  );
  payment.run("told");
  payment.run("held");
  db.prepare(
    "INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at) VALUES ('a-1', 'books_no_client:told', 'Record it.', 1, ?1, ?1)",
  ).run(TOLD);
  refund.run("r-1-before", "told", "processed", BEFORE);
  refund.run("r-2-waiting", "told", "created", BEFORE);
  refund.run("r-3-after", "told", "processed", AFTER);
  refund.run("r-4-held", "held", "processed", BEFORE);
  apply(db, THIS);

  const marked = db.prepare("SELECT id, books_settled_at AS at FROM refunds ORDER BY id").all();
  expect(marked.map((row) => ({ ...row }))).toEqual([
    { id: "r-1-before", at: TOLD },
    { id: "r-2-waiting", at: null },
    { id: "r-3-after", at: null },
    { id: "r-4-held", at: null },
  ]);
});
