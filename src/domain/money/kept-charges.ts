// A payment's charge kept, and a part-refunded payment with none kept, in SQL over the payment `p`: read by Finance's
// Payments ledger (src/domain/money/payment-ledger.ts) and by the Books sync (src/domain/books/books-sync-payments.ts).
// Kept here, with no statement of its own, so the sync's path does not take in the ledger's reads.

import { visitOwnPayment } from "../../config/statuses.ts";

/**
 * A charge kept: a late fee, a change's kept charge or a no-show charged and not refunded. The sync raises its own
 * invoice (src/domain/books/books-kept.ts), never waiting for the visit's.
 */
export const keptCharge = `p.appointment_id IS NOT NULL AND (
    p.kind = 'late_fee'
    OR EXISTS (SELECT 1 FROM visit_changes c WHERE c.payment_id = p.id AND c.kind IN ('cancelled', 'replaced')
      AND c.kept_amount > 0)
    OR EXISTS (SELECT 1 FROM no_show_cases n WHERE n.appointment_id = p.appointment_id AND ${visitOwnPayment("p")}
      AND n.decision = 'charged' AND n.kept_amount > 0
      AND NOT EXISTS (SELECT 1 FROM no_show_disputes d WHERE d.case_id = n.id AND d.ruling = 'refunded')))`;

/**
 * The sync sets only a payment still whole against its invoice, and keeps a part-refunded one's rest only as a charge
 * kept: any other is ops'.
 */
export const refundedInPartWithNothingKept = `p.status = 'partially_refunded' AND NOT (${keptCharge})`;
