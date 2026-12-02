# 0359. A reminder before a consultation, and the nudges

- Status: accepted, on the owner's brief of 2 December 2026
- Amends [0300](0300-payment-links-on-whatsapp.md) on what a template awaiting approval holds back
- Date: 2026-12-02
- Topic: Messages and the CRM

## Context

The owner's launch brief asked for four WhatsApp messages we did not send: a reminder two hours before a
consultation; nudges two and seven days after a consultation to book the fit; a Google review request after a fit;
and a nudge to invite a friend after the second service visit. Each needs its template approved by WhatsApp first,
which the owner submits.

## Decision

1. **The reminder** (`consultation_soon`, `consultation_soon_v1`, utility): each consultation starting within two
   hours, written once by a pass every quarter hour, from its visit as it stands when it goes. None for a
   consultation booked within those two hours, whose confirmation has just gone; one moved away from the time, or
   begun, is not sent.
2. **The nudges**, each written once by the hourly pass from the reminder hour in India, as the follow-ups are:
   - `fit_nudge` and `fit_last_nudge`, two and seven days after a consultation the client is going ahead from, while
     no fit is booked; one written is let go if a fit is booked before it goes;
   - `review_request`, seven days after a first fit that was done, once a client, unless a remedy was given since
     the fit; its link is our Google Business Profile's (`src/config/reviews.ts`), and none is written while it is
     not set;
   - `referral_nudge`, after the client's second service visit done, once a client.
3. **Consent and stopping.** Each goes only with the client's consent to WhatsApp about visits, and carries the link
   that stops them, as the other reminders do. They are WhatsApp's alone: no alert is written beside them in the app,
   whose Home shows the visit and the next step (migration 0252).
4. **Held until approved.** While a template is in `AWAITING_APPROVAL`, its messages are not even written. Once
   WhatsApp approves one, a pull request takes it out of the list, and they start from the next pass. The four nudges
   are submitted as marketing templates, the reminder as utility.
5. **Words.** Each text follows the others' voice; the first line names no hair system, as a lock screen shows it.
   The words and their variables are in [the template list](../whatsapp-templates.md).

## Consequences

- The days are fixed in code (`NUDGE_DAYS`, `src/domain/visits/nudges.ts`); making them settings is a follow-up.
- Marketing templates cost more a message than utility ones, and WhatsApp may hold back marketing messages to a
  number that has had many.
- Whether the consent to WhatsApp about visits covers a review request and an invite is counsel's to confirm.
- Tests: `test/worker/messages/nudges.test.ts`, `test/node/policy/approved-templates.test.ts`,
  `test/node/api/message-templates.test.ts`, `test/node/policy/client-alert-kinds.test.ts`.
