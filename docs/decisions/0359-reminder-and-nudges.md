# 0359. A reminder before a consultation, and the nudges

- Status: accepted, on the owner's brief of 2 December 2026. Amended 29 December 2026 by [0479](0479-told-of-their-own-visit.md): a message about their own visit goes unless the client has said no.
- Amends [0300](0300-payment-links-on-whatsapp.md) on what a template awaiting approval holds back
- Date: 2026-12-02
- Topic: Messages and the CRM

## Context

The owner's launch brief asked for four WhatsApp messages we did not send: a reminder two hours before a
consultation; nudges two and seven days after a consultation to book the fit; a Google review request after a fit;
and a nudge to invite a friend after the second service visit. Each needs its template approved by WhatsApp first,
which the owner submits.

## Decision

1. **The reminder** (`consultation_soon`, `consultation_soon_v1`, utility): each consultation, or consultation and fit,
   starting within two hours, written once by a pass every quarter hour, from its visit as it stands when it goes.
   None for one booked within those two hours, whose confirmation has just gone; one moved away from the time, or
   begun, is not sent; one moved four hours or more is reminded again before its new time.
2. **The nudges**, each written once by the hourly pass from the reminder hour in India, as the follow-ups are:
   - `fit_nudge` and `fit_last_nudge`, two and seven days after a consultation the client is going ahead from, while
     no fit is booked and no hair system is on order for them (a first fit made to order still to settle, or a custom
     order neither cancelled nor refunded); one written is let go if either comes about before it goes;
   - `review_request`, seven days after a first fit that was done, every client once, whatever their fit was like:
     Google's rules forbid asking only the happy ones. Its link is our Google Business Profile's
     (`src/config/reviews.ts`), and none is written while it is not set;
   - `referral_nudge`, after the client's second service visit done, once a client.
3. **Consent and stopping.** The reminder is about a visit, and goes under the client's consent to WhatsApp about
   visits, with the link that withdraws it, as the day-before reminder does. The nudges ask more of the client, so they
   go under the one consent we hold for messages beyond a visit, the launch alert's (`whatsapp_launches`), with the
   link that withdraws that alone: stopping a nudge never stops a visit's message. No new consent is asked for. All
   five are WhatsApp's alone: no alert is written beside them in the app, whose Home shows the visit and the next
   step (migration 0252).
4. **Held until approved.** While a template is in `AWAITING_APPROVAL`, its messages are not even written, the
   reminder's included. Once
   WhatsApp approves one, a pull request takes it out of the list, and they start from the next pass. The four nudges
   are submitted as marketing templates, the reminder as utility. The four nudges leave the list as the reminder does:
   the owner ruled on 2 December 2026 that the launch alert's consent covers them.
5. **Words.** Each text follows the others' voice; the first line names no hair system, as a lock screen shows it.
   The words and their variables are in [the template list](../whatsapp-templates.md).

## Consequences

- Marketing templates cost more a message than utility ones, and WhatsApp may hold back marketing messages to a
  number that has had many.
- Few clients hold the launch alert's consent today, which only the waitlist asks for, so the nudges reach few until a
  consent to such messages is asked at booking. The owner ruled that the launch alert's consent covers a nudge to
  book, a review request and an invite; what a consent asked at booking should say is a follow-up.
- The timings are fixed in code: `NUDGE_DAYS`, the reminder's two hours and the invite's second service visit. Making
  them settings ops set is a follow-up.
- Tests: `test/worker/messages/nudges.test.ts`, `test/node/policy/approved-templates.test.ts`,
  `test/node/api/message-templates.test.ts`, `test/node/policy/client-alert-kinds.test.ts`.
