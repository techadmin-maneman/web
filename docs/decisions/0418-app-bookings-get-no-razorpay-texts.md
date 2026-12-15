# 0418. A visit booked in the app gets no text from Razorpay

- Status: accepted, on the owner's ruling of 15 December 2026
- Date: 2026-12-15
- Topic: Money and Books
- Amends [0300](0300-payment-links-on-whatsapp.md): Razorpay's text goes beside the WhatsApp message only for a visit booked elsewhere

## Context

A client who books in the app pays there, and since ADR 0358 a one visit's fit is paid there too, before it starts. A
payment link still reaches such a visit where ops close it by hand with the fit unpaid, and Razorpay then texted the
link and sent its reminders, beside our WhatsApp message. The owner ruled on 15 December 2026 that Razorpay's messages
do not go out for bookings made in the app.

## Decision

1. **A visit booked in the client's app** (its booking's `booked_from` is `app`) has its link made with Razorpay's text
   and reminders off. The link goes on WhatsApp at once (ADR 0300) and shows on its card in the app.
2. **Ops sending it again** sends the WhatsApp message again, at once, and never asks Razorpay to text it: under the
   token it went with, or under a new one where none is open while Razorpay's link is. A link closed is not sent.
3. **Where it was booked** is the visit's first booking, as its job card names it: a visit booked on the site or by
   ops and moved since in the app is texted, one booked in the app and moved by ops is not.
4. **Every other link** (a booking from the site, the WhatsApp form or the console, a custom order) is texted by
   Razorpay as before.

## Consequences

- A client of the app whose WhatsApp message fails has only the app's card; the failed message raises "Message not
  delivered" for Care, as any does.
- Tests: `test/worker/money/app-booked-links.test.ts`.
