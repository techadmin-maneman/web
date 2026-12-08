# 0385. The questions before a visit

- Status: accepted, on the owner's approval of 8 December 2026
- Date: 2026-12-08
- Topic: Field work
- Amends [0106](0106-a-clients-hair-profile.md): the profile records less, and the client may fill in some of it
- Amends [0376](0376-booking-inside-whatsapp.md): a third form inside WhatsApp

## Context

A technician asked for the hair loss stage, the remedies tried and the skin conditions and allergies at the visit itself, so
nothing could be prepared for them. They also took the head's four measurements, the wave and the hairline, which the
owner no longer wants recorded.

## Decision

1. **What the profile no longer records:** the head's circumference, front to nape, ear to ear and temple to temple, the wave and
   the hairline. The wave comes off custom orders too. What a client's old versions hold stays, for their export, until
   an erasure.
2. **Who is asked.** A client with a consultation, a consultation and fit or a first fit tomorrow, and only for what we do not have:
   their stage, the remedies they have tried, and with those their skin conditions and allergies. A service visit or a
   replacement asks nothing.
3. **When.** At the city's reminder hour the evening before, after the visit's reminder. One message a visit's day, with two
   buttons: Answer here opens a form inside WhatsApp, and the other the app. Where an environment has no form, Answer here
   sends the app's link.
4. **In the app,** Home has a line to the same questions, from that hour until the visit starts.
5. **The answers are a version of the hair profile,** under neither a technician nor staff: the latest, with what it left out filled
   in. Nothing we had is changed by them, and once a client has answered they are not asked again, so someone not sure of
   their stage is not asked twice.
6. **Who sees them.** The technician's card, once it opens, and their profile step, which starts from them; and the client's page in
   the console. A fit is still made only to a profile a technician or ops recorded.
7. **They stay with us.** The answers are health information, on no consent of their own, as the history is (0106). The form
   comes to us sealed, so MSG91 holds none of it, and no log, audit entry or queue does.

## Consequences

- WhatsApp approved the message on 8 December 2026. An environment whose forms are not published answers Answer here with
  the app's page.
- A technician whose phone has not read the answers may record a profile without them. Ops are told it came from an
  older version, as for any other, and the client's answers stay among the versions.
