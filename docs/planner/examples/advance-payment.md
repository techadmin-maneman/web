# Advance payment link at the consultation, a percentage set by ops

- **Asked:** "Partial payment links to be generated from the console" (17 December 2026)
- **Area:** console, API
- **Size:** L

## Means

At the consultation, when the client is interested, staff send a link for an advance. The advance is a percentage of
the recommended first fit's price, set by ops in Settings. When the first fit is booked, the client pays its price
less the advance.

## Now

- The console sends payment links in three places: booking a visit, a custom order and a general payment link
  (`src/domain/money/pay-links.ts`, `src/domain/money/custom-order-links.ts`). Every link asks for the full amount.
- Every paid visit is paid in full when it is booked, and the consultation ends with the technician recommending a hair
  patch.

## Change

- An ops setting: the advance as a percentage of the recommended first fit's price.
- Staff can send the advance link from the client's page after a consultation.
- Booking the first fit charges its price less the advance already paid.

## Not in scope

- The client choosing how much to pay, or fixed instalments with due dates (offered, not chosen).
- Part-payment links anywhere else.

## Done when

- With the setting at 20%, the advance link for a ₹X first fit asks for 20% of ₹X, and booking that first fit asks
  for the rest.
- An unpaid advance link changes nothing about the first fit's price.

## Questions asked

1. How should a partial link work? Options: 1. Staff set the part amount; 2. Client picks how much; 3. Fixed
   instalments; 4. Something else. **Answer:** "This is for advance payment, to be collected at the consultation if
   the customer is interested. We can make a ops setting which is x% of the price"
2. Said back: the advance is x% of the recommended fit's price, and booking the fit charges the price less the
   advance. Is that right? **Answer:** "Yes"

## Open

- Whether the advance is refundable and how long the link stays open were settled later, on 19 December: fully
  refundable, open 24 hours, both ops settings. A ticket written today asks these before saving.
- The say-back called the visit "the fit"; say "first fit", as `docs/glossary.md` has it.
