-- Migration number: 0300
-- Books' refusal kept on the record it refused, so the console quotes it beside its Books status
-- (docs/decisions/0261-razorpay-money-in-books.md, docs/decisions/0168-bills-in-books.md and
-- docs/decisions/0171-vendor-credits.md). Nothing is backfilled: an earlier refusal stays in its alert.

-- What Books said when it last refused to record the payment or set it against its invoice; null once it goes through.
ALTER TABLE payments ADD COLUMN books_refused TEXT;

-- What Books said when it last refused the receipt's bill; null once the bill is made.
ALTER TABLE receipts ADD COLUMN books_refused TEXT;

-- What Books said when it last refused the claim's vendor credit; null once the credit is made.
ALTER TABLE supplier_claims ADD COLUMN books_refused TEXT;
