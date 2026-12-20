# 0421. One profile a person, and their Timeline first

- Status: accepted, on the owner's yes of 20 December 2026
- Date: 2026-12-20
- Topic: The ops console
- Amends [0413](0413-leads-for-growth.md): what has passed with a lead is on their Timeline, not under Follow-up; [0082](0082-try-ons-in-the-app.md): staff see a person's try-ons too; [0307](0307-the-people-rulings.md): Clients lists only those who have been fitted

## Context

A person's page holds each kind of record in a tab of its own, so nobody could read in order what had happened with
them: a call is under Follow-up, the visit it led to under Visits, what they paid under Payments.

## Decision

1. **The page opens on a Timeline, a lead's and a client's alike:** one list, newest first, of contacts logged,
   follow-ups set, how they reached us, when they were lost, reopened and first fitted, chats, tasks opened and closed,
   visits booked, moved, cancelled and done, payments and refunds, custom orders, try-ons, consents, and staff's notes.
   Each line says when, whose it was and what, opens its record, and can be narrowed to its kind.
2. **`GET /api/clients/{id}/timeline` reads it from the records themselves** (`src/domain/timeline/`); nothing is written
   for it. Whoever may open the page may read it, but for the tasks: each reads those of their own departments, in the
   person's city, as on the board ([0302](0302-tasks-written-by-hand.md)), Growth too. It answers facts, and the console
   words them.
3. **A chat is a line a day in India**, with how many messages and the last of them. Our automatic messages and the
   buttons they pressed are left in the chat.
4. **A task's two lines are its span's** ([0147](0147-task-spans.md)), which the cron writes each night, so a task
   opened today is on the Timeline tomorrow and in the open tasks above it now. A concern has no span, so its two lines
   are its own row's. The tasks of a record merged into theirs stay on it, as their audit entries do.
5. **A contact's audit entry keeps when its follow-up was for** (`follow_up_at`), as the next one takes its place. One
   set before that reads only that it was set.
6. **Their try-ons are under Photos, after their visits' photographs:** each the photograph they uploaded beside the look
   made from it, with the date, the stage and, on one made while the site asked for it, the colour. They are listed by
   the app's own rule ([0082](0082-try-ons-in-the-app.md)): claimed with their proved number, and not failed. One is
   listed once its look is made, and stays, its image said to be deleted, once the retention rule
   ([0084](0084-a-clients-try-on-is-kept.md)) lets it go.
7. **A try-on's image is a photograph of theirs to staff** ([0031](0031-access-and-audit.md)): opened by the same press,
   which is logged before any image is served, and kept to the cities whoever asks may reach. There are no signed
   links: `GET /api/clients/{id}/try-ons/{try_on_id}/{image}` serves it through the session.
8. **A person may have a birth year** (`people.birth_year`), the year alone, from 1940 to 18 years before this one. It is
   optional. Whoever may set their city sets it on their page, which shows the age it makes them; the technician asks it
   at a demo, a one visit's included, with the hair profile. The phone sends it only where it was changed, so a card
   read before ops put it right does not undo that. The audit log says it was set, never the year. It is in the
   person's export, an erasure blanks it, and it goes to no vendor.
9. **Growth sees every person whole, a client as a lead:** both lists, and on the page every tab, chat, photograph, try-on
   and technicians' alert, and who the same person may be ([0419](0419-a-number-not-checked.md)), in the cities its role
   is given and logged as Care's looks are. What Growth may change stays a lead's alone
   ([0413](0413-leads-for-growth.md), point 9).
10. **Leads, Clients and Technicians are three entries of the menu,** none under another, at a desk and on a phone.
    Leads lists whoever has not been fitted, and Clients whoever has (`clientSql`, `src/domain/clients/client-list.ts`),
    both by the one rule (`fittedSql`, `src/domain/clients/fitted.ts`), so a person is in exactly one of them and moves by
    themselves once their first fit is done; a demo alone moves nobody. Someone marked not a client is in neither.
    Clients' views are all, Visit booked, Nothing booked and Needs something, and its search and its recently opened hold
    clients alone. The header's search finds everyone, leads and clients each under their own heading. A person's page is the same from either
    list, and stands in the menu and the trail under the one they are in.
11. **Money on the Timeline is one line each, a payment or a refund.** One for a custom order names the order, whose own
    lines say only that it was placed, or cancelled before it was paid.

## Consequences

- An address that asked Clients for the leads (`/clients?view=lead`) opens Leads; one that asked for the fitted opens
  all of Clients. The people a campaign link brought may be in either list, so the figure on Campaign links opens neither.
- Someone whose own hair patch, not from us, we have serviced is still a lead by that rule
  ([0406](0406-service-your-own-patch.md)).
- A visit that kept no closing time is dated by its start.
- The audit log is kept for a time, so a loss, a reopening or a follow-up older than that leaves the Timeline.
