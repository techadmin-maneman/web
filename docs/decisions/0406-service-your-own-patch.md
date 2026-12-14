# 0406. Service your own patch

- Status: accepted, on the owner's rulings and approval of 13 December 2026
- Date: 2026-12-14
- Topic: Booking and visits
- Amends [0085](0085-services-ops-can-edit.md): a service visit's service is also chosen by whether we fitted the client
- Amends [0358](0358-the-fit-is-paid-before-it-starts.md): a visit closed as "Can't be serviced" gives its payment back too
- Amends [0105](0105-a-consultation-and-fit-in-one-visit.md) and [0376](0376-booking-inside-whatsapp.md): the forms book one
  visit that is paid for before it is booked
- Amends [0375](0375-the-whatsapp-menu.md): the menu's Book consultation is now Book a visit; the old words still open it
- Amends [0204](0204-the-sites-price-pipeline-removed.md): /book says this one service's price, read from the price book

## Context

Someone who wears a hair patch from elsewhere could book nothing but a consultation: a service visit was for a client we
had fitted. Some want their patch serviced first, and may move to ours later.

## Decision

1. **One service of its own.** A service visit, "Service, your own patch", its tier `own_patch`: Rs. 1,200 with GST and an
   hour to begin with, both ops' in Settings. It is offered only to a client we have not fitted, and is the only service
   visit they are offered; the others only to one we have. One rule decides it for the app, the console and the API
   (`servicesFor`, `src/policy/own-patch.ts`).
2. **It fits nobody.** A service of a patch we did not supply makes nobody a fitted client: they may still book a
   consultation or a first fit, and hair patch prices still follow the consultation. They may refer, as anyone whose
   visit is done. One is to come at a time, whoever books it: the console is told of the one that stands in the way, and
   a payment that lands late for a second goes back.
3. **Paid when it is booked:** in the app at checkout; from the console, the site and WhatsApp by payment link.
4. **One line is accepted first.** "We'll handle it with care. We can't guarantee a patch we didn't supply." The client
   accepts it once, in their own app, for every such visit; which wording and when is kept. Until they have, the visit's
   tasks do not start: the technician's phone waits and may ask again, which is an alert in the client's app, and the API
   refuses the tasks too. Home asks for it beneath the visit, and first of all once the visit is under way. Nobody accepts
   it for them.
5. **A patch too worn to service.** Before the first task is done, the line accepted or not, the technician may close the
   visit as "Can't be serviced", with a photograph of the patch, kept as the visit's after photograph of it. What the
   client paid goes back in full at the close, once however often the phone sends it, and they are told; a free visit it
   was booked on goes back too. One Razorpay refuses is left to ops. The console's record of the visit says it couldn't
   be serviced.
6. **The record of it** is kept as the terms agreed to are: given in their data, and left by an erasure, as it says which
   wording and when and nothing about them. Where two records are merged, the first accepted stands.
7. **On the site and WhatsApp it is the third choice.** /book and the booking form in the chat offer "Service my own patch"
   with its price on the day picked, where it is sold; an invite's page does not, as an invite is for a first fit. The slot
   is held, the Razorpay link is sent on WhatsApp, and /book goes on to it; the visit is booked once the link is paid, and
   the slot let go if it never is. A start is offered only if its link can still be paid before it. It costs what the city
   the visit goes to charges, which is the account's address where there is one: where that is not the pincode typed, the
   link's amount may differ from the one shown, and Razorpay's page says it before anything is paid. It is sold only while
   clients book and pay online: it is never a request for ops, and takes no discount code.
8. **One link at a time.** Asked for again at the same time, the same link is given back. For another time, the new slot is
   held first; then the earlier link is cancelled and its slot let go, and only then is the new link made. Where the
   earlier one stands, paid or not known to be shut, the new slot is let go instead. Of two presses at once, the one held
   first stands. A hold left with no link, its press cut off, is let go at the next press after two minutes, once any link
   Razorpay made for it is cancelled; until then they are asked to try again. An hour on, a link Razorpay could not say
   it had made is looked for by its reference, so one that was paid is never missed, and with none there the time goes
   back; a booking ops make by link is kept and let go the same way. Back on /book without paying, the
   page says the link is on WhatsApp while it can still be paid, and nothing once it is paid or has closed. A number is
   told any of this only once it is proved, as of any booking; a client we fitted is told to book in the app.

## Consequences

- Someone with both a consultation and this service to come is told on WhatsApp of the consultation.
- The form in WhatsApp is made anew at Meta, as a published one never changes. One sent before it, which works for a day,
  lists the third choice without saying what is to pay; only staging has sent any.
- The technician's Options at a visit leave it out: it is sold before the visit, never at one.
- The console's stage and the retention figures count a client we service this way as active, as they do any client we
  service. One who then stays away reads "Fitted", the stage every lapsed client has, though we fitted them nothing.
