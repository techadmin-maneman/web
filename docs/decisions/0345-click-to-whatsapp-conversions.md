# 0345. Click-to-WhatsApp ads' conversions

- Status: accepted
- Amends [0288](0288-attribution-and-conversions.md)
- Date: 2026-11-30
- Topic: Platform

## Context

[0288](0288-attribution-and-conversions.md) tells Meta of each booking, consultation done and payment, matched by a
hashed number and, from the site, Meta's cookie. A client a click-to-WhatsApp ad brings never visits the site, so Meta
could not tie their booking to the ad. The chat's first message carries the ad's click ID (`ctwa_clid`), which MSG91
passes on and [0288](0288-attribution-and-conversions.md) already keeps on the chat's touch.

Meta takes such a client's events through its Conversions API for Business Messaging:

- `action_source` is `business_messaging` and `messaging_channel` is `whatsapp`;
- `user_data` carries our WhatsApp Business Account and the click ID;
- the event goes to the dataset linked to that account, under a token with `whatsapp_business_manage_events`;
- it takes only its own event names, and an event at most a week old;
- it does not remove an event sent twice.

The owner's Meta developer account was verified on 30 November 2026, and the owner asked to go ahead. This was gap 2
of the attribution plan agreed on 20 November.

## Decision

1. **A client is told of as the chat's** when the latest of Meta's ads to bring them, before the event and within
   0288's 90 days, was a click-to-WhatsApp ad, and the event is at most a week old, less an hour for a run's sends.
   - A click on Meta's ads to the site after the chat keeps the site's way. Each click, by its `fbclid`, is dated by
     the earliest of the client's touches that tell of it, its landing. A form carries its landing's click for
     months, and a form's touch may hold a cookie the server made at the form's own time. A touch's time gives way
     to the time Meta writes in its cookie only where the cookie is of that same click: a browser that kept an older
     click's cookie lands from a new click with both.
   - A lead left on the site, and a service paid, always go the main way (decision 3).
   - Anything older goes as any other client's, so it is still counted.
2. **Each conversion goes one way, never both.** It is still one Meta send with one state (`meta_state`), so no
   migration is needed. Meta does not remove a chat's event sent twice, so:
   - a chat's send that got no answer is given up with its words, never tried again (a main send, counted once by its
     `event_id`, is tried again as before);
   - a send whose chats credentials Meta refuses took nothing, and goes the main way at once. Ops are told once, under
     their own alert, until a chat's is taken again. Meta's own refusal of its main credentials still holds every
     send, as 0288 item 9 has it.
3. **Meta's names for a chat's events:**
   - a consultation booked is `LeadSubmitted`;
   - a consultation done is `QualifiedLead`;
   - a first fit paid is `Purchase`, with its value before GST in rupees.
   - A service paid has no chat's name but `Purchase`, which the main way keeps for a first fit, so it goes the main
     way as `ServicePaid`.
4. **What goes:** our WhatsApp account's ID and the ad's click ID, nothing else of the client's, with the same
   `event_id` as before.
5. **Three secrets, all or none:** `META_WABA_ID`, `META_CHATS_DATASET_ID` and `META_CHATS_TOKEN`. They switch it on
   beside Meta's own; with none set, nothing changes. A Worker with some and not the others refuses to start, as
   0288's do.
6. **The privacy notice** names the click code "in the link or WhatsApp chat you came by". It is still version 1.01:
   production has never served the notice, so nobody has accepted the earlier words.

## Consequences

- Click-to-WhatsApp ads can be optimised and reported on by bookings and sales, not only by chats started.
- Meta's own reading of purchases from chat text must stay off for our WhatsApp account, or a sale counts twice.
- The Worker's chats token needs `whatsapp_business_manage_events` alone. The wider `whatsapp_business_management`
  is for the one-off dataset lookup, on a developer's machine.
- Staging sends only test records, which are never sent, so the live check is a ₹100 ad on production's number. See
  go-live.
- Tests: `test/worker/attribution/chat-ad-conversions.test.ts` (from MSG91's webhook to Meta's request),
  `test/worker/attribution/conversions.test.ts`, `test/worker/attribution/conversion-requests.test.ts`.
