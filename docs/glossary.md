# Glossary

The words the code, the database and the API use for the same few things, and which one means what. Where two surfaces use one word differently, both meanings are here, and the one to use in new code is named.

## A visit and its records

| Word            | Means                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **appointment** | One visit to one client at one time: a row of the `appointments` table, our own record (ADR 0110). The code's word for the row.                                                                                  |
| **visit**       | The same appointment as the client sees it: the app's _Visits_, `/api/visits`. A consultation, a service, a first fit or a replacement (`VISIT_TYPES`).                                                          |
| **job**         | The same appointment as its technician sees it: `/api/tech/jobs`. A write to it is a **job event** (`job_events`), landed once by its event ID (ADR 0038).                                                       |
| **outcome**     | What a visit came to once it closed: done, partly done or a no-show, with its times and reasons (`visit_outcomes`, ADR 0199).                                                                                    |
| **booking**     | Making a visit: a **hold** paid for, or free, written as a visit in the request that confirms it (`src/domain/booking/bookings.ts`). Not a record of its own. A Phase 1 booking was a lead with a proposed date. |
| **hold**        | A client's claim on a time while they pay, ten minutes (`slot_holds`, ADR 0045). Confirmed once paid, it keeps its time until it is booked or refunded (ADR 0068).                                               |
| **request**     | A day and window asked for while self-serve booking is off, which ops confirm (`consultation_requests`, ADR 0060).                                                                                               |

## Services and prices

| Word           | Means                                                                                                                                                                                                                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **kind**       | One of the four kinds of visit: consultation, first fit, service visit, replacement (`VISIT_TYPES`). It decides the technician's steps, the booking rules and the fees, and a new one needs a release. A hold, an appointment and the API call it `type`; the `services` table, `kind`.  |
| **service**    | What a client books: a kind and a tier of it, with its own name, length, place in the kind's order and Books item (`services`, ADR 0085). Ops add, rename, time, order, retire and restore them. Also the kind `service`, a service visit: new prose says "service visit" for the kind.  |
| **tier**       | A service's code within its kind: `standard`, `premium`, or another ops add, made from its first name and never changed. The price book's second key, so a service's prices stay its own whatever it is renamed.                                                                         |
| **standard**   | Each kind's first service, the one there has always been: what a hold with no tier books, and the site's Standard column. The site's Premium is the services coded `premium`.                                                                                                            |
| **offered**    | A service not retired by a day (`isOffered`). Clients see one only while it is offered and priced; one retired from a day stays as it was sold to anyone who bought it before.                                                                                                           |
| **price book** | `price_book`: every price by what it prices (a kind or a late fee), its tier, and the day it applies from, with GST. Never back-dated, so what was sold stays readable; a hold keeps the price it was sold at (ADR 0068). Set in the console's Services and prices (ADR 0061, ADR 0085). |

## Time

| Word                  | Means                                                                                                                                                                                                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **window**            | One of the three the client books: morning 9–12, afternoon 12–4, evening 4–8 (`BookingWindow`, `WINDOW_TIMES`; ADR 0035). What new code means by the word.                                                                                                                                          |
| **visit window**      | Phase 1's rough preference on the booking form: weekday or weekend, morning or evening (`VisitWindow`, a lead's `first_choice_window`). Still read for Phase 1 leads.                                                                                                                               |
| **window label**      | Two meanings, by surface: on `/api/me` it is Phase 1's words for the booked page, "before noon" or "after four" (`WindowLabel`); on `/api/visits` and `/api/tech/jobs` it is the window, morning, afternoon or evening. The API fields keep their names; renaming them is a change to the contract. |
| **window_start**      | An appointment's booked start, an instant; `window_end` its end. Not a window in the sense above.                                                                                                                                                                                                   |
| **slot**              | One of the dispatch board's four columns a day (`SLOTS_PER_DAY`).                                                                                                                                                                                                                                   |
| **unit**              | Two meanings, by part. Here, half a slot, the grain the day is counted in: eight a day (`UNIT_STARTS`), so a replacement's slot and a half is three. In stock, one labelled piece (below). Say **half-slot** for the first in new prose.                                                            |
| **claim**             | A row in `slot_claims` holding one unit, or one window, of one technician's day, for a hold (ADR 0069).                                                                                                                                                                                             |
| **rate-limit window** | The India hour or day a counter counts in (`src/domain/sign-in/rate-limit.ts`). Nothing to do with a visit's time.                                                                                                                                                                                  |

## People

| Word           | Means                                                                                                                                                                                                                        |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **person**     | Anyone we hold a number for: a row in `people`. The code's word for the row.                                                                                                                                                 |
| **client**     | A person who may sign in to the app: one with a booked consultation or a later visit (`src/domain/sign-in/login.ts`). Fitted, a lead or nothing booked (`clientStateOf`).                                                    |
| **lead**       | Two meanings: a row in `leads`, what a form, a try-on, a call or a first message on WhatsApp left, which reaches the CRM; and, as a client's state, a person booked but not yet fitted. The CRM's own record is also a Lead. |
| **customer**   | The person's record in Books, where invoices and payments are (`books_customer_id`). Books' word, never ours.                                                                                                                |
| **technician** | A field technician ops add in the console's Technicians, in `technicians`. They sign in on one phone at a time (ADR 0052).                                                                                                   |
| **staff**      | Whoever Cloudflare Access let into the ops console: a person's e-mail, or a service token (`staffOf`, `src/http/audit.ts`).                                                                                                  |

## Stock and purchasing

| Word               | Means                                                                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **place**          | Where stock is kept: the national warehouse, a zone's hub, a city's stockroom, or a technician's kit, each under one above it (`stock_places`, ADR 0155).                                            |
| **kit**            | The stock a technician carries, a place of its own, checked each evening against tomorrow's visits (ADR 0181).                                                                                       |
| **stock code**     | One product of hair system to the client's spec: base size, colour, grey and density (ADR 0156). A client is matched to exactly one, never a near one (ADR 0173).                                    |
| **lot**            | A delivery of a stock code or a consumable, with the supplier's lot and the day it expires; stock leaves a place soonest-expiring first (ADR 0157).                                                  |
| **unit**           | In stock, one hair system piece received, with its own label and QR code; each movement moves the units it takes (`stock_units`, ADR 0161). Not the day's half-slot.                                 |
| **movement**       | A change in what a place holds, the ledger's only kind of row: a balance is always summed from them (`stock_movements`).                                                                             |
| **purchase order** | What we order of a supplier, at the supplier's price, approved by an Operations manager, and a second above the amount ops set (ADR 0166). Its **receipt** takes what arrived into stock (ADR 0167). |
| **recall**         | A lot blocked everywhere in one action: its wearers told, their replacements owed free (ADR 0187).                                                                                                   |
| **cycle count**    | A place's stock counted on its period, the counter shown only what to count (ADR 0185).                                                                                                              |
| **supply plan**    | What each city needs over its supplier's lead time, drafted from the forecast; approving a line sends its transfer or drafts its order (ADR 0180).                                                   |

## Customer Care

| Word             | Means                                                                                                                            |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **thread**       | Every message with one number, matched to its client where we know it (`conversations`, ADR 0129). Also called the chat.         |
| **reply clock**  | When a chat must be answered by, counted in Care's hours; past it, the chat is a task (ADR 0132).                                |
| **City matter**  | What Care send to a client's city because it needs the city: a technician's visit, a word with the city team (ADR 0135).         |
| **remedy**       | Free service visits Care give a client, with why: at once within the limit ops set, above it once a manager approves (ADR 0143). |
| **not a client** | Someone who wrote to us and is no client to be, a supplier or a wrong number, as Care mark them beside the chat (ADR 0396).      |

## Removing a person

| Word                 | Means                                                                                                                                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **deletion request** | A client asking, in the app, for their account to be deleted (`deletion_requests`). Ops decide it within the days `DELETION_DECIDED_WITHIN_DAYS` sets.                                                                       |
| **erasure**          | The act itself (`eraseAndQueue`, ADR 0019 and 0066): photographs deleted, the person blanked, the CRM and Books told. Done in the console only: a decided deletion request, or Erase on a person's own page. All or nothing. |

## The client's words

What the site, the app and the WhatsApp messages call these things, one word each. `test/node/architecture/client-glossary.test.ts` holds the client's copy to the first six rows and to the try-on's look, and every copy, staff's included, to "demo" and "hair patch". The consent notices keep the words they were published in (`src/config/notices.ts`), since a consent records the version its person saw; the legal pages may say "photograph" and "simulation", and "consultation" until their next version.

| Say                                        | Not                                      | Where it matters                                                                                                                |
| ------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **free service visit**                     | credit, visit credit                     | The referral reward, everywhere the client reads it, the terms included.                                                        |
| **missed visit**, missed-visit charge      | no-show, not home                        | A visit the client was not home for, and what it costs them.                                                                    |
| **the Mane Man example card**              | house example, house sample, our example | The card a referrer shares when not their own before and after.                                                                 |
| **switch off** your photo card             | revoke                                   | Taking a referrer's own card back.                                                                                              |
| **service visit**, every month             | monthly service, the monthly visit       | The visit after the first fit.                                                                                                  |
| **photo**                                  | photograph                               | Every photo the client takes or is shown.                                                                                       |
| **look**                                   | simulation, result, preview              | What the try-on makes. "Preview" stays for the referral card's preview of what a friend sees.                                   |
| **first fit**                              | the fit, for the visit                   | The visit that fits a hair system. "Fit" alone is how it fits, as in the guarantee; "Demo and fit" is the one visit's name.     |
| **demo**                                   | consultation                             | The free first visit, shown as "Demo", and "Demo and fit" for the one visit. The code still names it `consultation` (ADR 0420). |
| **time**, with Morning, Afternoon, Evening | window, hour                             | The part of the day a visit is booked for.                                                                                      |
| **visit**                                  | booking                                  | What the client has. "Booking" only opens a message about one: "your booking has moved".                                        |
| **hair patch**                             | hair system, system, piece, patch        | The product, always both words. The code still names it `hair system` (ADR 0387).                                               |

## Names left from FSM

Zoho FSM is gone (ADR 0110), but some columns still carry its name. Phase 6 of [codebase-upgrade-plan.md](codebase-upgrade-plan.md) renames or drops them.

| Name              | Means                                                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fsm_invoice_id`  | On `appointments`: the visit's invoice in Books.                                                                                                    |
| `fsm_write_state` | On `job_events` and `dispatch_moves`: `written` once the row has landed. A job event a later one superseded is `rejected`.                          |
| `fsm_id`          | On `appointments`, `pieces` and `technicians`: a column that must be filled, which a new row fills with its own ID. Nothing reads it for a purpose. |
