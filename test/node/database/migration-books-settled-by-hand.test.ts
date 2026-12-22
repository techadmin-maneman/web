// The payments ops had settled in Books by hand before it was kept, marked so from the task each raised
// (docs/decisions/0428-where-books-stands-and-why.md). Every name and number is made up.

import { expect, it } from "vitest";
import { ALERT_WORDS } from "../../../src/config/alert-words.ts";
import { apply, databaseBefore, migrationNamed } from "./migrations.ts";

const THIS = migrationNamed("_books_settled_by_hand.sql");
const AT = "2026-12-01T06:30:00.000Z";
const DONE = "2026-12-02T06:30:00.000Z";
const ID = {
  done: "11111111-1111-4111-8111-111111111111",
  open: "22222222-2222-4222-8222-222222222222",
  untold: "33333333-3333-4333-8333-333333333333",
  nothing: "44444444-4444-4444-8444-444444444444",
};

it("marks a payment whose task to settle by hand was marked done, and none still open or told of something else", () => {
  const db = databaseBefore(THIS);
  const payment = db.prepare(
    `INSERT INTO payments (id, razorpay_order_id, razorpay_payment_id, amount, refunded_amount, currency, status,
       created_at, updated_at)
     VALUES (?1, 'order_' || ?1, 'pay_' || ?1, 200000, 50000, 'INR', 'partially_refunded', '${AT}', '${AT}')`,
  );
  const alert = db.prepare(
    "INSERT INTO alerts (id, key, message, count, first_seen_at, last_seen_at, resolved_at) VALUES (?, ?, ?, 1, ?, ?, ?)",
  );
  for (const id of Object.values(ID)) payment.run(id);
  const byHand = (id: string) => ALERT_WORDS.books_by_hand({ payment: id, left: 150_000, books: `bp-${id}` });
  alert.run("a-1", `books_unapplied:${ID.done}`, byHand(ID.done), AT, AT, DONE);
  alert.run("a-2", `books_unapplied:${ID.open}`, byHand(ID.open), AT, AT, DONE);
  alert.run("a-3", `books_unapplied:${ID.open}`, byHand(ID.open), AT, AT, null);
  const nothing = { what: `payment ${ID.nothing}`, why: "invoice inv-1 is void", books: "bp-4" };
  alert.run("a-4", `books_unapplied:${ID.nothing}`, ALERT_WORDS.books_unapplied(nothing), AT, AT, DONE);
  apply(db, THIS);

  const marked = db.prepare("SELECT id, books_settled_at AS at FROM payments ORDER BY id").all();
  expect(marked.map((row) => ({ ...row }))).toEqual([
    { id: ID.done, at: DONE },
    { id: ID.open, at: null },
    { id: ID.untold, at: null },
    { id: ID.nothing, at: null },
  ]);
});
