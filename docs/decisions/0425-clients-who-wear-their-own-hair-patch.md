# 0425. Clients who wear their own hair patch

- Status: accepted, on the owner's approval of the drawings on 20 December 2026. Amended 21 December 2026, on the
  owner's rulings: the first fit they may book with no demo is priced, as a replacement is (point 3), and a demo changed
  into the service uses a free service visit they hold, or a discount code entered before they agree (point 6)
- Date: 2026-12-20
- Topic: Booking and visits
- Amends [0406](0406-service-your-own-patch.md): its point 2, a service of another brand's hair patch now makes its
  client an existing customer, and its point 3, a demo changed into the service is paid by a link sent as they agree
- Amends [0407](0407-the-patch-they-wear.md): the record also holds the brand and the last service elsewhere, and when it
  is due to be replaced is always worked out
- Amends [0299](0299-fit-today.md): a demo may also become a service of the client's own hair patch, on the same visit
- Amends [0359](0359-reminder-and-nudges.md): one welcomed has the nudge about the service, not those to book a fit
- Amends [0413](0413-leads-for-growth.md): a lead is also over once we have serviced their own hair patch
- Amends [0361](0361-prices-after-the-consultation.md): the first fit they may book with no demo shows its price before
  any consultation

## Context

People who wear another brand's hair patch were leads for good: we serviced it, and they had no reminders, no list and no
record of what they wore beyond its type.

## Decision

1. **One record for every hair patch.** Brand, type, the month or day fitted and when it is due to be replaced are said in
   the same words and the same place whoever supplied it. Another brand's is `current_patches`, with its brand and when
   another place last serviced it; ours is its piece. The size and tape or glue are in the hair profile alone. An end typed
   before ends were worked out stays until the type or the month fitted is changed. A brand or a last service put right
   keeps the record's row, so a call already closed stays closed. The console lists every one worn in one table, newest
   first: an earlier record of theirs counts as another hair patch only where the next was fitted in a later month, as
   any other change puts the same one right. Clients see theirs in their app too, on Home and on Your hair patch, once
   anything is known of it: its month of life is counted as ours is, from the first of the month it was fitted.
2. **Marked** means a record of a type other than None. Staff mark someone on their page or as they log a contact, a
   technician at a demo, and booking the service marks them too, as Not known until somebody says. "Mark own hair patch"
   keeps its words, beside ADR 0460's icons.
   "Own hair patch" is a filter in Leads and in Clients, each with columns of its own, not a list or a menu entry. In
   Clients the soonest service due or visit booked is first. Both show the last service and when the next is due, in red
   once that has passed with nothing booked. A lead's service past due is a task for their owner, by the At-risk client's
   rule: the same days after the due day, the same day it lapses, nothing booked or paid for. It goes once we are in
   touch with them, and never comes up for one lost, one who asked not to be contacted or one not to be called about it.
   A lead has one task at a time: it waits behind any other of theirs.
3. **A lead until we first service it.** A done first fit, or a done service of their own hair patch, ends lead status;
   a demo alone does not. From then on they are a client: reminders, renewals, the At-risk task, and Clients in the
   console. They are still not fitted: their first hair patch from us is a first fit at the first fit price. Once
   theirs falls due before the next service would, the app offers that first fit in the service's place, on Home in a
   replacement's words, and the WhatsApp reminder says it too. They may book it from the month theirs falls due with no
   demo, as the hair profile was taken at the first service, its price shown and paid as they book, as a replacement's
   is, though no consultation was done. A demo done since the last service is
   followed by a first fit, as anyone's is; one done before it is not. A consultation and fit in one visit closed with neither a decision nor a piece recorded makes nobody a client.
4. **The first service asks what we need to look after them.** The hair profile step is on every service of another
   brand's hair patch, with its brand, type and month fitted, each of which may be not known. The visit does not close
   without it, done or partly. One that can't be serviced, a no-show and a visit ops close by hand need none of it. The
   technician's close no longer asks what these clients wear; a demo's that ends in not now asks whether they wear one,
   and if so its brand, type, month fitted and last service. Before it, from the booking to its start, the client's app
   asks the questions before a visit (ADR 0385), and of the hair patch its brand, month fitted and last service: what
   nobody has said yet, once, any of it left empty. An end staff typed stays through their answers. The reminder and the
   WhatsApp form do not ask before these visits.
5. **Messages of their own until then.** Marked for the first time, by staff or at a demo, they get a welcome that offers
   the service with a link to book and no price, in the place of the nudges to book a fit; and one nudge, the days ops set
   later (3 to start), where no visit is booked and they are not lost. Both go under the launch alert's consent, read as
   they are written and again as they are sent, and carry the link that stops them. Nobody on record before this, nobody
   who books the service, and nobody marked by their answers before a visit is welcomed. Their first service is confirmed
   and reminded in words that name it, and the care guide follows it by three hours; later ones are as any service visit.
   One who has not agreed to messages about visits gets the payment's receipt in the confirmation's place.
6. **A demo may become the service, on the same visit.** Until it closes, the technician changes it, with signal, where the
   client was never fitted by us, their day has room from now and payment is taken online. The visit keeps its check-in
   and before photographs; its tasks and the hair profile are done as a service's. It can't be changed back. The price is
   the day's as it is changed, kept in `changed_demos`. The client agrees to our care line and to what it costs them in
   their app, at that visit, whatever they accepted before, and their app says which price it showed. A free service
   visit they hold covers it whole, used up as they agree and given back where it can't be serviced, as a booked one is;
   with none, a discount code entered on the visit before they agree comes off it. With nothing to pay, they agree and
   no link is made. Otherwise the agreement and its payment link are written together, so a link is always there to ask
   Razorpay for again; it stays open as long as a one visit's. The work does not wait for the
   payment. Where it can't be serviced, an unpaid link closes with the visit, our own `/pay` address for it too, and a
   payment made, or landing after, goes back in full. A link Razorpay will not cancel is told to ops, and asked of again
   if the client is erased.
