// The visit whose invoice in Books carries what a payment paid for, in SQL over the payment `p`: read by Finance's
// Payments ledger (./payment-ledger.ts) and by the Books sync (src/domain/books/books-sync-payments.ts), so the ledger
// waits for the very invoice the sync sets the payment against.

/**
 * An advance's is the fit it was taken off, for the payment that paid its link and no other; a custom order's is the
 * fit whose sent invoice carries it, null until then; any other's is the visit it names.
 */
export const invoicedVisit = `CASE WHEN p.kind = 'advance'
    THEN (SELECT l.fit_id FROM advance_links l
          WHERE l.id = p.advance_link_id AND l.razorpay_payment_id = p.razorpay_payment_id)
    ELSE COALESCE(p.appointment_id, (SELECT k.invoiced_fit_id FROM custom_orders k
          WHERE k.person_id = p.person_id AND k.razorpay_payment_id = p.razorpay_payment_id)) END`;
