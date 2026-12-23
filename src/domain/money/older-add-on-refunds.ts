// Refunds made before each kept what it gave back (migration 0319), an add-on taken off, told by their sum: only a
// payment still waiting to be settled in Books needs to know (src/domain/books/books-sync.ts).

import { visitOwnPayment } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { addOnsPaid } from "./add-on-refunds.ts";

interface VisitGivenBack {
  readonly payment_id: string;
  readonly id: string;
  readonly person_id: string;
  readonly type: VisitType;
  readonly tier: string | null;
  readonly window_start: string;
  readonly service_city: string | null;
  readonly one_visit: string | null;
}

/** Marks each such refund of at most `cap` payments, the one of an add-on's own sum as its refund, once an add-on. */
export async function tellOlderAddOnRefunds(db: D1Database, cap: number): Promise<void> {
  const { results: visits } = await db
    .prepare(
      `SELECT p.id AS payment_id, a.id, a.person_id, a.type, a.tier, a.window_start, a.service_city, a.one_visit
       FROM payments p JOIN appointments a ON a.id = p.appointment_id
       WHERE p.books_payment_id IS NOT NULL AND p.books_applied_at IS NULL AND p.books_settled_at IS NULL
         AND ${visitOwnPayment("p")}
         AND EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.gave_back IS NULL)
         AND EXISTS (SELECT 1 FROM appointment_add_ons x
                     WHERE x.appointment_id = a.id AND x.added_from = 'booking' AND x.removed_at IS NOT NULL)
       ORDER BY p.captured_at LIMIT ?1`,
    )
    .bind(cap)
    .all<VisitGivenBack>();
  for (const visit of visits) {
    const { results: refunds } = await db
      .prepare("SELECT id, amount, gave_back FROM refunds WHERE payment_id = ?1 ORDER BY created_at, id")
      .bind(visit.payment_id)
      .all<{ id: string; amount: number; gave_back: string | null }>();
    const owed = (await addOnsPaid(db, visit)).filter((addOn) => addOn.takenOff).map((addOn) => addOn.amount);
    const takes = (amount: number): boolean => {
      const at = owed.indexOf(amount);
      if (at >= 0) owed.splice(at, 1);
      return at >= 0;
    };
    // An add-on whose refund is marked already is not another's.
    for (const refund of refunds) if (refund.gave_back === "add_on") takes(refund.amount);
    const older = refunds.filter((refund) => refund.gave_back === null);
    await db.batch(
      older.map((refund) =>
        db
          .prepare("UPDATE refunds SET gave_back = ?2 WHERE id = ?1 AND gave_back IS NULL")
          .bind(refund.id, takes(refund.amount) ? "add_on" : "other"),
      ),
    );
  }
}
