-- Migration number: 0310
-- What each step of a supplier claim was written with, kept apart (docs/decisions/0169-supplier-claims.md). The one
-- `note` each step wrote over stays on the claims it was written on, as it does not say which step's it is.

-- What the supplier was told as it was sent.
ALTER TABLE supplier_claims ADD COLUMN note_sent TEXT;

-- What was written as it was settled.
ALTER TABLE supplier_claims ADD COLUMN note_settled TEXT;

-- Why it was withdrawn.
ALTER TABLE supplier_claims ADD COLUMN note_withdrawn TEXT;
