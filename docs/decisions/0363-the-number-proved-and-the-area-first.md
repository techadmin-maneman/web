# 0363. The number proved and the area on /book's first page

- Status: accepted, on the owner's approval of 4 December 2026
- Date: 2026-12-06
- Topic: Booking and visits
- Amends [0116](0116-book-asks-for-the-name-and-number-first.md): three steps, the number proved and the pincode asked
  on the first
- Amends [0288](0288-attribution-and-conversions.md), point 14: the browser's `generate_lead` is sent at Book, for a
  proved number in a pincode we serve, not when the first step is sent

## Context

/book's first step kept the name and number as a lead, and the ads counted it as their Lead at once (ADR 0288, point
14). So every number typed counted, whether or not it was the person's, and wherever they lived. Ad sets bidding for
Leads learned from numbers we could never visit. The owner approved new boards on 4 December 2026
(`design/site-redesign/boards/PhoneBook.dc.html`, `LaptopBook.dc.html`): the WhatsApp code proves the number before the
pincode opens, and only a pincode we serve gets Book.

## Decision

1. **Three steps.** About you: the name, the number and the two agreements, then the WhatsApp code, then the pincode.
   Your visit. Your address. Where we do not come, the second step is the list.
2. **The lead is still kept at the first press.** Continue sends `POST /api/lead` as before (ADR 0116, point 2), with
   no event ID, so it is no ad Lead. Then the code is sent (ADR 0285). A tab that has already proved the number, at the
   try-on, is sent no code.
3. **The proved number reads as set.** Once the code is entered, the name and number show as text, with "Confirmed ·
   Change", and the two agreements go: they were given with Continue. Change brings the form back, the agreements with
   it, and the number needs a new code. The same name and number again sends only the code, and no second lead. While the code waits, it stays for the number it went to: a name changed meanwhile goes on with it, with no second lead and no new code, and an agreement unticked stops it there.
4. **Book is the Lead.** The pincode opens on the same step. For a pincode we serve, "Book your free consultation →"
   posts `POST /api/lead/served` with the proof, the pincode and an event ID. The lead takes the pincode's city, and
   `lead_submit` is recorded under that ID, once for each lead. The answer says whether this press counted it for the ads, and only then does the browser send `generate_lead` and the Pixel's `Lead` with the same ID: not after a reload, another pincode or the list and back, nor for a client's number or someone who asked that nothing more of theirs go to Google or Meta. One number may press Book ten times a day. It asks no Turnstile: the code was asked with one, and the
   proof is the check. Its idempotency key is the event ID. Back and Book again with nothing changed sends nothing. A proof more than 30 minutes old is refused; a new code is sent with the area kept, and its field says why. If the new code cannot be sent, the form opens again, and the button says the code expired before it says why no new one came.
5. **A pincode we do not serve goes to the list at once.** It is no ad Lead.
6. **Words.** The page reuses its own: Continue, "Book your free consultation →", and the code's field. Four are
   new: "Confirm my number", "Confirmed", "Your WhatsApp code has expired. We’ve sent a new one." for a proof Book
   finds run out, and "Your WhatsApp code has expired." said before why the new one could not be sent. The code's line "Sent on WhatsApp to +91 … It confirms the number is yours." goes (owner, 4 December
   2026); the field is shared, so it goes from the invite's page too. The code's digits stay their size.
7. **The booking is unchanged.** It sends the first step's proof, so a second code is asked only if it ran out (ADR
   0285). The invite's page, `/r/:code`, is otherwise not changed.

## Consequences

- A Lead now means a proved number in an area we serve. The ad sets stay on Lead, and move to Schedule (a booked
  consultation) once bookings reach about 50 a week for each.
- Someone who stops before the code has still left their name and number.
- The code is asked on the first step rather than at the address, so a visitor still enters one code.
- A reload on the first step shows the form again, filled in from the tab. Continue then sends no code, since the tab
  holds the proof, and the pincode is asked again.
- Tests: `test/worker/site/public-lead.test.ts`, `test/node/site/booking-flow.test.ts`, `e2e/book-number.e2e.ts`,
  `e2e/book.e2e.ts`, `e2e/book-errors.e2e.ts`, `e2e/book-api.e2e.ts`; on staging, `e2e/site-staging/lead.e2e.ts`.
