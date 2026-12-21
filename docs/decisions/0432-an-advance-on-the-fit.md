# 0432. An advance on the fit

- Status: accepted, on the owner's approval of the drawn screens, 21 December 2026
- Date: 2026-12-21
- Topic: Money and Books
- Amends [0358](0358-the-fit-is-paid-before-it-starts.md): a fit after an advance is paid its balance before it starts
- Amends [0415](0415-gst-by-what-is-sold.md): an advance is charged GST at the fit's rate

## Context

A fit is booked by paying its whole price up front. A client who is interested but not ready to pay it all could not
hold their place with part of it. The owner asked for an advance in the tech plan for the week of 21 December 2026,
approved the plan on 20 December 2026 and the drawings on 21 December 2026.

## Decision

1. **Full prepay stays.** Beside it, a technician at a visit's close or ops on a client's Payments tab can send the
   client an advance link: a share of the recommended hair system's fit price (`recommendedProduct`), the share and how
   long the link takes payment set by ops (`payment_links.advance_percent`, 20 to begin with, and
   `payment_links.advance_hours`, 24 to begin with). The server works out the amount from the setting and the price on
   the day it is sent; an amount in the request is never read. A client with no hair system recommended is sent none.
2. **One at a time.** An advance link is not sent while another of the client's is open or paid and not refunded. A
   link past its close takes no payment, so sending again makes a new link, as a visit's closed link is not sent again.
3. **The technician sends only for their own visit.** The technician's route serves a job assigned to them, as the
   close's other routes do.
4. **Each advance is a row of `advance_links`** (migration 0304), and its payment is of kind `advance`, naming the link
   it paid. The link's message is a new template, held in `AWAITING_APPROVAL` until MSG91 approves it.
5. **The balance is paid before the fit starts.** Wherever a first fit is charged, a paid advance not refunded is taken
   off its price on the fit's day, and counts against whichever hair system the client then picks.
6. **Fully refundable.** Ops refund an advance from the Payments tab in full, never in part, through Razorpay, with
   `money: manage` as any refund. Cancelling the fit refunds it in full, whatever the notice.
7. **Books waits.** Until Books takes a GST advance receipt, the sync leaves an advance alone and the Ledger shows it
   grey, "Waiting for Books". Production waits for that.

## Consequences

- An advance is money taken before any visit is on the books; it makes its client a client (`client_since`), as any
  payment does, but leaves them on Leads until their first fit.
- A restore that loses `advance_links` rows loses the link a payment was netted against; ops check Razorpay's
  dashboard.
