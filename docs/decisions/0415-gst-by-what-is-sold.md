# 0415. Each visit is taxed as what it sells

- Status: accepted, on the CA's answer the owner gave on 15 December 2026
- Date: 2026-12-15
- Topic: Money and Books
- Amends [0274](0274-gst-on.md): the one code for every visit, and 18% on all of them

## Context

Every price was set at 18% and every Books item waited for one code, `BOOKS_SAC`, which the CA had still to send. The
answer is two codes and two rates, by what is sold.

## Decision

| What is sold                                                              | Code         | GST                                       |
| ------------------------------------------------------------------------- | ------------ | ----------------------------------------- |
| A first fit or a replacement: the hair patch and its fitting, on one line | HSN 67042090 | 18%                                       |
| A service visit, of our patch or their own                                | SAC 999721   | 5%, with no input tax credit              |
| A consultation, where it is charged                                       | SAC 999721   | 5%, with no input tax credit              |
| What is kept of a cancellation, a no-show or a late move                  | its visit's  | its visit's, GST included in what is kept |

1. **The code goes with the kind of visit** (`GST_CODES`, `src/config/gst.ts`), written on each Books item by the hourly
   check once GST is on. `BOOKS_SAC` is gone.
2. **The rate is the price's, as before**, set in the console with each price. A first price now opens on the rate its kind
   carries (`src/policy/usual-gst.ts`), ops' to change.
3. **A fit stays one line at one rate.** It is priced as its hair patch and a service visit; the visit within it carries the
   whole's 18%, in its parts as the client reads them too.
4. **A free consultation is not invoiced**, and what is kept is invoiced at the rate its payment was taken at: both as they
   were.
5. **The client's price does not change.** Prices are set with their GST in them, so a service visit's stays what it is and
   the figure before GST rises.

## Consequences

- Each service visit's price is set again at 5%, from the day after; a visit is invoiced at the rate of its day's price,
  whatever it was paid at, and comes to the same total.
- Input credit is not ours to take on what service visits use. Books claims it on every supplier's bill; the CA reverses that
  part in the returns.
- Tests: `test/node/policy/gst.test.ts`, `test/node/policy/policy-packages.test.ts`, `test/worker/vendors/books-items.test.ts`,
  `e2e/ops/cities.e2e.ts`, `e2e/ops/settings-services.e2e.ts`.
