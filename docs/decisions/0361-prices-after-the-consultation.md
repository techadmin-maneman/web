# 0361. Prices after the consultation, and a first fit in its parts

- Status: accepted, on the owner's rulings of 3 December 2026
- Amends [0211](0211-packages.md) and [0348](0348-a-replacement-is-a-new-hair-system.md) on how the client app shows a
  first fit's and a replacement's price
- Amends [0272](0272-the-one-visit-is-paid-through-razorpay-only.md) on the words that named the Razorpay link
- Amends [0204](0204-the-sites-price-pipeline-removed.md): `/api/published-prices` is retired
- Date: 2026-12-03
- Topic: Money and Books

## Context

The site gives no price: its comparison says a hair system is "Quoted free, before anything is fitted" (0204). The
client app gave every price to anyone signed in. A client with nothing but a consultation booked could open "Compare
the four hair systems" and read each first fit's and service visit's price, and a booked consultation and fit said
"From Rs. 21,000 including GST, only if you go ahead". The owner: "They should be visible only after the
consultation."

A first fit is its hair system and its package's service visit, added up (0211, 0348), so the app showed figures like
Rs. 26,200: a Rs. 25,000 hair system and a Rs. 1,200 service visit. The owner found them odd: "It should be clarified
that it is the price of the patch + a service."

## Decision

1. **No price before the consultation.** A client is given prices once a consultation, or a fit or any visit after one,
   is done: the visits Refer opens on. In a one visit still under way, they are given them once the technician sends the
   hair system chosen to approve, as its price is then on Home. Before then, the packages the app compares carry no
   price, only how long each hair system lasts and how often it is serviced. A consultation and fit in one visit says no
   price before the visit, only whether its discount code leaves nothing to pay; the client meets the price when the
   technician sends the hair system to approve (0358). The client API leaves the figures out, so the app holds none. The
   public `/api/published-prices`, which nothing on the site read any more, is retired, and publishes none.
2. **A first fit and a replacement show their parts.** Wherever the app prices one, after the consultation, it says the
   hair system's price and the service visit's beside the total: on the compare screen, as the first fit is booked, and
   as it is approved in a one visit. The parts add up to the total; a discount code comes off the hair system's part.
   The invoice still carries one line, as the CA ruled.
3. **Each hair system's three points** on the compare screen are the range's facts the site publishes (0215): what it
   is made for, its base and its hairline. The site's table and the app read them from one module.
4. **GST is said once a screen** where these prices show, above them, read before any price, not under every figure.
   The pay step and the invoice still carry the GST, and Payments says it beneath its list and beside what is owed. A single figure elsewhere goes without
   it: a link to pay on Home, what is owed or left to pay at a visit, a service visit's price. The owner asked to say it
   "at one place instead of mentioning it everywhere".
5. **The app does not name the payment provider.** The owner: "There is no need to mention that the payment is via a
   Razorpay link anywhere in the app." A payment reads by its method ("UPI"), a link to pay as one that opens in a new
   tab.

## Consequences

- A package ops add in the console has no points on the compare screen until its facts are added beside the range's.
- A one visit's card no longer says a price, so a code on it reads as applied, not as an amount off.
