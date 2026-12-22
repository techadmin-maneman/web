// The payments Books already left with nothing to be set against, marked so for the Ledger from the alert each raised
// (docs/decisions/0428-where-books-stands-and-why.md). Every name and number is made up.

import { expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_books_set_against_nothing.sql");
const AT = "2026-12-01T06:30:00.000Z";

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
  payment.run("nothing", AT);
  told("nothing", "payment nothing", null);
  payment.run("settled", AT);
  told("settled", "payment settled", AT);
  payment.run("part", AT);
  told("part", "Rs. 500 of payment part", null);
  payment.run("set", AT);
  payment.run("waiting", null);
  apply(db, THIS);

  const marked = db.prepare("SELECT id, books_unapplied_at AS at FROM payments ORDER BY id").all();
  expect(marked.map((row) => ({ ...row }))).toEqual([
    { id: "nothing", at: AT },
    { id: "part", at: null },
    { id: "set", at: null },
    { id: "settled", at: AT },
    { id: "waiting", at: null },
  ]);
});
