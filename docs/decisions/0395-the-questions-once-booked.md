# 0395. The questions, once booked

- Status: accepted, on the owner's approval of 13 December 2026
- Date: 2026-12-13
- Topic: Field work
- Amends [0385](0385-the-questions-before-a-visit.md): asked as soon as a visit is booked, and again in the evening's reminder
- Amends [0285](0285-every-site-booking-is-a-sign-in.md): the booked page stays while there are questions to answer
- Amends [0383](0383-an-address-with-no-place-on-the-map.md): the chat asks the questions after the building

## Context

A client was asked their hair loss stage, remedies and skin conditions only from the evening before the visit, in a message
of its own after the reminder. The owner asked for them to be offered straight after the booking, wherever it was made, and
for the evening to bring one message, not two.

## Decision

1. **From the booking.** A client with a consultation, a consultation and fit or a first fit still to come is asked what we do
   not have (0385, point 2), however far off the visit is. Answering stays optional.
2. **On the site,** the booked page has a line to the questions, where any are left, and they open on the page. While they
   are there the page stays, rather than opening the app by itself; "Open the app" still opens it signed in. With nothing
   left to ask, it opens the app as before.
3. **The booking's answer carries what proves whose answers they are:** a token signed for that client alone, good for a day,
   which can do nothing else. The answers come with it and no number.
4. **In the app,** Home has its line from the booking until the visit starts.
5. **On WhatsApp,** a visit booked in our form is followed, after its confirmation and the building where that is asked, by the
   message with the form, once.
6. **The evening's reminder asks for what is still missing,** in one message: its own template, with Answer here beside the
   app's button. A client with nothing left gets the reminder as it was. Once WhatsApp has approved it, the questions'
   own message is no longer written; until then both go as they did. The reminder's alert in the app asks in the same way
   and opens the questions, for whoever WhatsApp does not reach; once they are answered, or the visit starts, it is the
   reminder as it was.

## Consequences

- An answer given after the booking is on the technician's card however early, and the evening asks nothing.
- WhatsApp approved the reminder with the questions in both languages on 13 December 2026. The questions' own message is
  kept for the day it might withdraw that.
