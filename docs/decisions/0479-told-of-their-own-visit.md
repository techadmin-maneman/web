# 0479. A client is told about their own visit unless they have said no

- Status: accepted, on the owner's ruling of 29 December 2026
- Date: 2026-12-29
- Topic: Messages and the CRM
- Amends [0025](0025-phase-2-conflicts-register.md), item 45; [0042](0042-client-profile.md); [0047](0047-visit-messages.md);
  [0069](0069-dispatch-under-concurrency.md); [0086](0086-the-next-visit-is-offered.md);
  [0095](0095-a-booking-fsm-refuses-is-held.md); [0096](0096-a-no-shows-charge-and-its-dispute.md);
  [0115](0115-a-move-to-another-day-waits-for-the-client.md), point 5; [0145](0145-technician-presets.md), point 4; and
  [0359](0359-reminder-and-nudges.md), point 3: each sent a message about a visit only on a yes
- Amends [0048](0048-referrals.md) and [0094](0094-where-a-consent-was-given.md): the waitlist and the app's booking ask no
  second yes
- Amends [0424](0424-a-city-with-no-pincode.md), points 3, 4 and 6: who hears of a launch in their city
- Amends [0446](0446-who-may-be-called.md), points 1 and 2: somebody we have already spoken to is called without a task

## Context

A message about a visit went only on a yes to "WhatsApp about visits", and was skipped in silence without one. Most ways of
booking never asked, so a visit the team booked had no confirmation, and one we cancelled was not told of. Staff rang clients
about moves the client could have read, and a technician could not say they were on their way.

## Decision

1. **A message about a client's own visit, booking or order goes unless they have said no.** One rule says so
   (`saidNoToVisitsSql`, `src/lib/asked-not.ts`), and everything that sends, skips or shows such a message asks it, most by
   `src/domain/privacy/own-visit-messages.ts`;
   `test/node/architecture/own-visit-rule.test.ts` fails where another file reads the record for itself.
2. **A no is** a yes taken back, a no said to us, a STOP, or an ask not to be contacted. Their latest word decides. No answer
   is not a no, nor is a box left empty. Where they never answered, a number that staff, or a call of ours, found to be somebody
   else's counts as a no until the number changes; staff may take their note back too. Nothing else ends it: not hearing from
   them, as it may be whoever holds the number, nor a number proved, a booking, or another record merged in. Staff's note is
   kept apart from why a lead is lost (migration 0345), which much of that does end. It goes where the number goes: merged into
   another record it stays with it as a second number, and is that record's own where it comes to sign in with it, unless they
   changed to it themselves, with a code entered on it. The database carries it, so the Worker before this one does too.
   Of records merged before migration 0345 it cannot be told which number is which, so in doubt the note stands: on every
   number of the record that stands, until the number changes, staff take the note back or they say yes. A stop said on a call is one where they had never
   answered; it ends where they book in the app themselves, or agree in the form inside WhatsApp, after it. A sign-in alone
   does not end it.
3. **A message that names no visit asks for something of theirs too**: a visit that stands or was done, a booking, or a hair
   patch being made. So a lead with no visit, and a number only typed on the site, get nothing they did not get before.
4. **What needs its own yes still does**: offers, reviews, nudges, cohort messages and photos. Receipts, refunds and payment
   links still go after a no.
5. **No yes is written for anybody.** The record holds only what people said. The app's switch reads on, with no date, for
   whoever is messaged without having answered, so that one tap stops it.
6. **A STOP is answered once**, also from somebody who had never given a yes and was being messaged.
7. **A move messages the client.** "Call about a move" is for a message that failed or a client who said no.
8. **Joining the waitlist is the yes to be told of its launch**, and to nothing else. It is kept on the entry
   (`launch_alert`), never as a yes to launches, which would open offers and reviews too. A no to launches still stops it.
9. **Somebody whose city staff set hears of its launch**, once, unless they said no (`hearsOfCityLaunchSql`). Left out is
   somebody of whom we have only a number typed on the waitlist's form, never proved, with its launch box left empty.
   So is a number found to be somebody else's, as in point 2; the same goes for a place by pincode.
   Their record is kept no longer for it.
10. **A flow calls somebody we have already spoken to** without asking Growth: a call of theirs that somebody
    answered. It counts here alone. A no, a STOP, an ask not to be called and the calling hours are asked as before.

## Consequences

- Nothing goes out because of the release. A message already skipped stays skipped, and a move already waiting for a call
  stays one.
- Calls kept before migration 0344 do not count for point 10.
- Somebody whose number was rightly theirs after all, and who never answered, hears from us again once staff take the note
  back or they turn the switch on in Profile. Where the lead is lost no more, staff mark it so again first.
- Someone who said no and then books in the app gets receipts and refunds alone, until they turn the switch on in Profile.
- With the Worker rolled back, people never asked are skipped again, and nothing is sent twice. Somebody who joined the
  waitlist without its second box is not told of a launch made in that time.
