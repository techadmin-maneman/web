# 0377. Messages in Hindi

- Status: accepted, on the owner's approval of 7 December 2026. Amended 23 December 2026: Hindi after the demo too
- Date: 2026-12-07
- Topic: Messages and the CRM
- Amends [0114](0114-whatsapp-business-platform-through-msg91.md): a text may have a Hindi template beside its English one

## Context

Someone could choose Hindi from the WhatsApp menu ([0375](0375-the-whatsapp-menu.md)) and book in Hindi
([0376](0376-booking-inside-whatsapp.md)), and everything we sent next was in English.

## Decision

1. **Who.** Someone whose chat's language is Hindi, before their demo and after it (the owner, 23 December 2026; until
   then it ended once they booked a fit). It is read as each message is sent. The app and their invoices are in English.
2. **Which messages.** Every one with Hindi words WhatsApp has approved: those of `src/config/hindi-templates.ts`, and
   those ops give a message ([0442](0442-new-wording-goes-to-whatsapp.md)). One with none goes in English. The code's are
   the look from a try-on; a visit reminded, moved, cancelled or missed, and its technician on the way; a demo booked,
   and the message after it; the waitlist, and word that we have come; and why a booking form booked nothing.
3. **One name, two languages.** At WhatsApp a Hindi text is its English template's second language: the same name,
   category, variables and buttons. The variables may come in another order, as Hindi's words do.
4. **What fills it in.** A message's writer gives its English values, and the Hindi of those that differ: the visit, the day,
   the hours, an unnamed technician, a place, free visits counted, where a refund goes. Every writer answers, or the code
   does not build. Names stay as they were typed, and so do what a payment link says it pays for and ops' reason for
   keeping an account.
5. **Read first, then approved, then sent.** A text goes in Hindi once it is in `HINDI_APPROVED`, and joins it once
   someone who reads Hindi has read it and WhatsApp has approved it. Until then it goes in English.
6. **MSG91 alone sends Hindi.** The WhatsApp bridge, which sends our own words, has the English ones.

## Consequences

- Someone who changes their number is messaged in English from then on: the menu, where a language is chosen, is only for
  people who have not booked.
- For the same reason, a client who chose Hindi has no way of their own back to English.
- A call reads the same choice ([0441](0441-calls-in-the-flows.md)), so it too is in Hindi after the demo where it has a
  Hindi script.
- Changed Hindi words are approved again, as changed English ones are.
