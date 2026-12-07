# 0377. Messages in Hindi

- Status: accepted, on the owner's approval of 7 December 2026
- Date: 2026-12-07
- Topic: Messages and the CRM
- Amends [0114](0114-whatsapp-business-platform-through-msg91.md): a text may have a Hindi template beside its English one

## Context

Someone could choose Hindi from the WhatsApp menu ([0375](0375-the-whatsapp-menu.md)) and book in Hindi
([0376](0376-booking-inside-whatsapp.md)), and everything we sent next was in English.

## Decision

1. **Who.** Someone whose chat's language is Hindi, up to the end of their consultation. Once they book a fit, or have had
   one, their messages are in English, as the app, their invoices and their aftercare are. A consultation and fit in one
   visit counts as a consultation until it is fitted. It is read as each message is sent.
2. **Which messages.** Those someone gets up to then: the look from their try-on; a consultation booked, reminded, moved,
   cancelled or missed, and its technician on the way; the waitlist, and word that we have come; why a booking form
   booked nothing; and the one after the consultation. `src/config/hindi-templates.ts` has their words. Login codes,
   payments and nudges are in English alone.
3. **One name, two languages.** At WhatsApp a Hindi text is its English template's second language: the same name,
   category, variables and buttons. The variables may come in another order, as Hindi's words do.
4. **What fills it in.** A message's writer gives its English values, and the Hindi of those that differ: the visit, the day,
   the hours, an unnamed technician, a place. Names stay as they were typed.
5. **Read first, then approved, then sent.** A text goes in Hindi once it is in `HINDI_APPROVED`, and joins it once
   someone who reads Hindi has read it and WhatsApp has approved it. Until then it goes in English.
6. **MSG91 alone sends Hindi.** The WhatsApp bridge, which sends our own words, has the English ones.

## Consequences

- Someone who changes their number is messaged in English from then on: the menu, where a language is chosen, is only for
  people who have not booked.
- Changed Hindi words are approved again, as changed English ones are.
