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
   0288's 90 days, was a click-to-WhatsApp ad, and the event is at most a week old.
   - A later visit to the site from Meta's ads carries Meta's cookie, says more, and keeps the site's way.
   - A lead left on the site always goes the site's way.
   - Anything older than a week goes as any other client's, so it is still counted.
2. **Each conversion goes one way, never both.** It is still one Meta send with one state (`meta_state`), so no
   migration is needed.
3. **Meta's names for a chat's events:**
   - a consultation booked is `LeadSubmitted`;
   - a consultation done is `QualifiedLead`;
   - a first fit or a service paid is `Purchase`, with its value before GST in rupees.
4. **What goes:** our WhatsApp account's ID and the ad's click ID, nothing else of the client's, with the same
   `event_id` as before.
5. **Three secrets, all or none:** `META_WABA_ID`, `META_CHATS_DATASET_ID` and `META_CHATS_TOKEN`. They switch it on
   beside Meta's own; with none set, nothing changes. A Worker with some and not the others refuses to start, as
   0288's do.
6. **The privacy notice** names the click code "in the link or chat you came by".

## Consequences

- Click-to-WhatsApp ads can be optimised and reported on by bookings and sales, not only by chats started.
- Meta's own reading of purchases from chat text must stay off for our WhatsApp account, or a sale counts twice.
- Staging sends only test records, which are never sent, so the live check is a ₹100 ad on production's number. See
  go-live.
