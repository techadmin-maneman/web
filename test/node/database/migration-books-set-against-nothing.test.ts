// The payments Books already left with nothing to be set against, marked so for the Ledger from the alert each raised
// (docs/decisions/0428-where-books-stands-and-why.md). Every name and number is made up.

import { expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_books_set_against_nothing.sql");
const AT = "2026-12-01T06:30:00.000Z";
/** As long as a payment's own, which D1's limit on a pattern counts. */
const ID = {
  nothing: "11111111-1111-4111-8111-111111111111",
  part: "22222222-2222-4222-8222-222222222222",
  set: "33333333-3333-4333-8333-333333333333",
  settled: "44444444-4444-4444-8444-444444444444",
  waiting: "55555555-5555-4555-8555-555555555555",
};

it("marks each payment set against nothing, and none set against its invoice in part or still to be set", () => {
  const db = databaseBefore(THIS);
  const payment = db.prepare(
    `INSERT INTO payments (id, razorpay_order_id, razorpay_payment_id, amount, currency, status, created_at, updated_at,
       books_applied_at) VALUES (?1, 'order_' || ?1, 'pay_' || ?1, 200000, 'INR', 'captured', '${AT}', '${AT}', ?2)`,
  );
  const alert = db.prepare(
    "INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at, resolved_at) VALUES (?, ?, ?, 1, ?, ?, ?)",
  );
  const told = (id: string, what: string, resolved: string | null) => {
    const message = ALERT_WORDS.books_unapplied({ what, why: "invoice inv-1 is void", books: `bp-${id}` });
    alert.run(`alert-${id}`, `books_unapplied:${id}`, message, AT, AT, resolved);
  };
  payment.run(ID.nothing, AT);
  told(ID.nothing, `payment ${ID.nothing}`, null);
  payment.run(ID.settled, AT);
  told(ID.settled, `payment ${ID.settled}`, AT);
  payment.run(ID.part, AT);
  told(ID.part, `Rs. 500 of payment ${ID.part}`, null);
  payment.run(ID.set, AT);
  payment.run(ID.waiting, null);
  apply(db, THIS);

  const marked = db.prepare("SELECT id, books_unapplied_at AS at FROM payments ORDER BY id").all();
  expect(marked.map((row) => ({ ...row }))).toEqual([
    { id: ID.nothing, at: AT },
    { id: ID.part, at: null },
    { id: ID.set, at: null },
    { id: ID.settled, at: AT },
    { id: ID.waiting, at: null },
  ]);
});
