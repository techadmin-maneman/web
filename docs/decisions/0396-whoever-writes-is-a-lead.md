# 0396. Whoever writes is a lead

- Status: accepted, on the owner's approval of 13 December 2026
- Date: 2026-12-13
- Topic: Messages and the CRM
- Amends [0138](0138-strangers-in-the-inbox.md): nobody is linked or saved by hand; a first message makes the lead
- Amends [0288](0288-attribution-and-conversions.md): a person is made from a message alone (its point 6), and the chat's touch is theirs at once

## Context

Someone new who wrote to our WhatsApp number stayed a number until Care saved them, by a name Care had to ask for. Most
were never saved, so they were in no list, no count and no follow-up. The owner asked for them to be made clients from
their first message, by the name WhatsApp gives, and ruled that they begin as a Lead like any other.

## Decision

1. **A first message makes a lead:** a person by the number, their WhatsApp lead dated by that message, the chat theirs, a
   Care person, and the touch that brought them, an ad's or a visitor's included. They agreed to nothing by writing, so
   they are not contactable, and the CRM's rule for a WhatsApp lead (0138, points 3 and 4) stands. Two messages at once make
   one lead.
2. **Not from a STOP alone, nor one of our technicians,** whether or not they still work with us. A STOP sent before the
   message that makes them a lead is kept as their no.
3. **The message is filed and answered first.** Where the lead could not be made, the cron makes it within a quarter of an
   hour, and ops are told where it makes none of those waiting; the same job makes leads of those who wrote before this rule. WhatsApp's name was not kept for them, so it comes with
   their next message.
4. **Their name is WhatsApp's until they give one.** Emoji, digits and links are taken out of it, and what is left is kept
   where it reads as a name; otherwise they have none, and the console shows their number in its place. A name typed where
   the number was proved, inside WhatsApp, or on a call takes the place of WhatsApp's for good. One typed in a form anyone can
   fill in fills a missing name only, and makes way for a proved one in its turn, since anyone may have typed it. A name they
   gave with their number proved is never replaced by a form, as before, nor is any once a visit of theirs is on the books.
5. **A booking needs a name.** Booking a visit in the console for someone with none asks for it. It is kept, and audited,
   with the booking once that stands, confirmed or its payment link made, so a booking refused leaves no name behind. It
   stands over one WhatsApp gave while staff were booking.
6. **"Not a client"** beside a chat is for a supplier or a wrong number: their lead and their Care person go, the chat closes,
   and they are in no list or count of clients, nor in Growth's cohorts. Pressed again, it all comes back as it was. It can be pressed only while
   writing is all they have done, and lifts by itself once they book, hold a time, leave their number, try a look or
   call. Both are audited.
7. **A client who moves to a number someone only wrote from** takes it, as from any record that never became a client. The
   lead that number had made goes.
8. **They are erased a year after they last wrote,** where they did nothing else, as anyone who never became a client is:
   their messages now count among the signs that they are still there.

## Consequences

- Growth's leads rise from the day this goes live: every writer counts, under WhatsApp, the ad or the visit that brought them.
- A client writing from a second phone is a lead of their own until the two are merged, so this goes to production with the
  merge.
- Someone with no address has no city, so only staff who reach every city see them, as with strangers' chats before.
- Tests: `test/worker/care/leads-from-chats.test.ts`, `test/worker/care/not-a-client.test.ts`,
  `test/node/policy/whatsapp-name.test.ts`.
