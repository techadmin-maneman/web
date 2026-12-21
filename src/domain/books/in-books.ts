// Where Books stands with a purchase order's receipt, made a bill (docs/decisions/0168-bills-in-books.md), and with a
// supplier claim settled as a credit, made a vendor credit (docs/decisions/0171-vendor-credits.md): read from what the
// sync keeps on each, as the console shows it beside them.

/**
 * A receipt's bill: made; refused by Books; waiting on a vendor the sync tried and could not make for its supplier; or
 * the next hourly sync's to do.
 */
export const RECEIPT_IN_BOOKS = ["applied", "refused", "vendor", "next_sync"] as const;

/**
 * A claim's vendor credit: made; refused by Books; waiting for its receipt's bill, which it is set beside; the next
 * sync's to do; or nothing for Books, as the claim was not settled as a credit.
 */
export const CLAIM_IN_BOOKS = ["applied", "refused", "bill", "next_sync", "none"] as const;

/** The receipt's place in Books, as a SQL expression on the receipt's alias and its supplier's. */
export const receiptInBooks = (receipt: string, supplier: string): string =>
  `CASE WHEN ${receipt}.books_bill_id IS NOT NULL THEN 'applied'
     WHEN ${receipt}.books_refused IS NOT NULL THEN 'refused'
     WHEN ${supplier}.books_vendor_id IS NULL AND ${supplier}.books_checked_at IS NOT NULL THEN 'vendor'
     ELSE 'next_sync' END`;

/** The claim's place in Books, as a SQL expression on the claim's alias and its receipt's. */
export const claimInBooks = (claim: string, receipt: string): string =>
  `CASE WHEN ${claim}.outcome IS NOT 'credit' THEN 'none'
     WHEN ${claim}.books_credit_id IS NOT NULL THEN 'applied'
     WHEN ${claim}.books_refused IS NOT NULL THEN 'refused'
     WHEN ${receipt}.books_bill_id IS NULL THEN 'bill'
     ELSE 'next_sync' END`;
