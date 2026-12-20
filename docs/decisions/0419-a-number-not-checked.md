# 0419. A number nobody checked, and the record a mistyped one made

- Status: accepted, on the owner's ruling of 15 December 2026. Amended 20 December 2026, on the owner's ruling: possibly
  the same person stays on both pages after one of the two becomes a client (point 2), and a code proves a number
  whatever its holder has booked (point 1).
- Date: 2026-12-15
- Topic: Messages and the CRM

## Context

/book's first step keeps the name and number before any code is asked (ADR 0116), so the team can call whoever stops
half-way, and ops' Add a client keeps the number they are told. One digit typed wrong makes a record nobody answers on,
while the person writes to us from their own number a minute later, as a lead did in December 2026. Nothing said the
first number was never shown to be theirs, nor that the two were likely one person. The owner asked for both to be said, as tags.

## Decision

1. **A number is checked** where something shows it is theirs: a code proved it, on the site, signing in to the app or
   on a try-on's claim, kept for good on their last lead (`leads.number_proved_at`) or the try-on
   (`tryon_jobs.number_proved_at`), whatever they have booked; they wrote to us from it or pressed a button in its chat
   (an archived chat alone shows nothing, as the archive takes chats of our messages too); they hold a session in the
   app on it, which lasts until the sweeper deletes the session, 30 days after it ends; or a visit was booked or held
   for them (`src/domain/clients/number-checked.ts`). Anyone else's shows "Number not checked": a warning badge in their
   page's head, and beside their step on Leads. A record whose number was given up to someone else has no number to
   check, and shows neither.
2. **Possibly the same person** is another record, first on record within a day of theirs, whose number is one digit
   apart, where one of the two numbers is checked. Both pages go on saying it once either is a client, a visit ops
   booked on the mistyped record included, until the two are merged or both numbers have been proved by the people
   themselves, by a code, a message or the app: a visit checks a number, but ends nothing here. So two people one digit
   apart, added within a day, are named to each other while either has only ever been booked by phone, or proved their
   number by a code alone before every code was kept, in December 2026, and not since. A code for a second number of
   theirs (ADR 0397) proves nothing of the one they sign in with. Neither erased (a record merged away is erased too).
   Each of the two pages says so in a warning notice naming the other, with a link to it, and Leads tags both, to staff
   who reach the other record. A WhatsApp lead is dated from its first message (ADR 0396), so a chat that came before
   the record was made still pairs. Staff whose roles only follow up leads, as Growth's do, are not told which client a
   lead may be: once the other record has been fitted, a lead's page tells them "Possibly the same person as a client",
   with no name, number or link, unless another role of theirs sees clients in that city (`followsLeads`,
   `src/policy/roles.ts`). The API leaves them out, not the page. This holds for the notice alone: the Growth role still
   views clients on their own pages (ADR 0413, point 9).
3. **Nothing is changed by it.** Care decide, and merge the two from Edit client (ADR 0397), then take the wrong number
   off as a second number. A number is never edited by hand: a typed one could point a client's account and messages at
   someone else's phone.

## Consequences

- A lead from /book's first step shows "Number not checked" until they enter the code, write, or book.
- Tests: `test/worker/clients/number-checked.test.ts`.
