# A client is told about their own visit unless they have said no

- **Asked:** "yes, change 97 to that" (29 December 2026), to: messages about a client's own visit, booking or order always go, unless they said no or sent STOP
- **Area:** API, console, technician app, client app, site, WhatsApp
- **Size:** M

## Means

A client who has a visit, a booking or an order with us hears about it on WhatsApp, whoever booked it, without a yes on
record. Only a no stops it: a no they gave, a STOP, or an ask not to be contacted. Offers and launch news still need
their yes, as do their photos.

## Now

- A message about a visit goes only with a yes on record; without one it is skipped, in silence
  (`underVisitsConsent`, `src/domain/messages/visit-message-text.ts`). Receipts, refunds and payment links pass
  (`TRANSACTIONAL_TEMPLATES`, `src/policy/consents.ts`).
- So these are not told: a visit we cancel with no refund due, a visit the team books, a free booking that falls through,
  a no-show dispute won with no money due back, a made-to-order patch ready to be fitted, a referred friend's free visits.
- A move by the team asks them to phone a client with no yes (`clientNotice`, `src/policy/dispatch.ts`), though the owner
  ruled "Message everyone" (`docs/decisions/0025-phase-2-conflicts-register.md`, item 45). The technician cannot send
  "on my way" to them (`apps/tech/src/job/TellClient.tsx`).
- The app asks with an unticked box as a visit is booked (`apps/app/src/booking/BookingSheet.tsx`). The site's waitlist
  asks with a second, unticked box whether to tell somebody who joins it (`site/src/islands/invite/Waitlist.tsx`).

## Change

1. One rule, in one place, for every message about a client's own visit, booking or order: it goes unless they have said
   no. A no is a yes taken back, a no said to us, a STOP, or an ask not to be contacted. No answer is not a no, nor is a
   box left unticked.
2. Every reader of the old rule follows it: what is sent, what is skipped, moves and proposed moves, the technician's
   card, the no-show cases, Dispatch and the call tasks. "Call about a move" is for a message that failed or a client who
   said no.
3. The app's box goes. Joining the waitlist is by itself the yes to be told of its launch; its second box goes.
4. Offers, launch news to anybody else, reviews, cohort messages and photos keep their own yes, untouched.
5. A number typed on the site and never proved gets nothing it does not get today.
6. The decisions that said otherwise are amended (0025, 0042, 0047, 0095, 0145 and any other), as are the words on
   screen, in the notices and in the API that say a yes is needed.

7. Somebody on a city's waitlist because staff set their city hears of its launch, once, unless they have said no
   (`docs/decisions/0424-a-city-with-no-pincode.md`).
8. Growth are not asked to approve a flow's call to somebody we have already spoken to.

## Not in scope

- Messages already skipped are not sent again. Nothing goes to anybody because of the release itself.
- Recording a consent for the client: ops still grant none, as `docs/decisions/0094-where-a-consent-was-given.md` says.
- Production and its data.

## Done when

- Each case under Now: told, with no yes on record; and not told after a no, a STOP or an ask not to be contacted.
- A client whose box in the app was left unticked is told; one who turned the messages off is not.
- A launch message, an offer and a review ask still go only with their own yes.
- A move by the team messages the client; the technician can send "on my way".
- A visit booked by the team: the confirmation, the reminder and what follows are sent, by both paths.
- A city launched: whoever staff had said is in it hears once, and nobody who said no.
- A call to somebody we have already spoken to makes no task for Growth; one to a stranger still does.
- No old skipped message is sent by the change. No migration, or the owner is told.

## Questions asked

1. The booking alone, or one rule for every message about a client's own visit? Options: 1. The booking; 2. One rule; 3. Something else. **Answer:** "yes, change 97 to that"
2. Said back: messages about a client's own visit, booking or order always go, unless they said no or sent STOP; marketing, photos and STOP stay as they are. Is that right?
   **Answer:** "yes, change 97 to that"

3. The city staff set, and Growth's approval, too? Options: 1. Both; 2. Neither; 3. Something else. **Answer:** "yes, fix both of those too"

## Open

None.
