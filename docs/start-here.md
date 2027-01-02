# Start here

For a developer new to this code: an hour's reading, a map of where each feature lives, and a first change walked
through.

## The first hour

1. **[README.md](../README.md)** (10 minutes). The five Workers, what each serves, and the "Words" table.
2. **[walkthrough.md](walkthrough.md)** (15 minutes). Read "A client's life, step by step" and "Actions and what
   they change": the platform as its users meet it.
3. **[getting-started.md](getting-started.md)** (20 minutes). Run it all on your laptop, with stand-ins for every
   vendor:

   ```sh
   npm ci
   npm run db:local
   npm run db:seed:local
   npm run dev:all
   ```

   Book a visit in the client app (`http://app.localhost:4322`), find it in the ops console
   (`http://ops.localhost:4323`), and do it as the technician (`http://tech.localhost:4324`). Every login code is
   `246810`.

4. **[architecture.md](architecture.md)** (10 minutes). The seven layers of `src/`, and "Where a thing goes".
5. **[glossary.md](glossary.md)** (5 minutes). An appointment, a visit and a job are one thing, seen by three people.

Read [CONTRIBUTING.md](../CONTRIBUTING.md) before your first pull request.

## Where each feature lives

Each feature names its files by folder. A name without an extension is a `.ts` or `.tsx` file, and a name ending in
`/` is a folder. `test/node/architecture/start-here-map.test.ts` fails when a file in `src/domain/` is missing from
this map, or when the map names something that no longer exists.

### Booking a visit

- **Database work** (`src/domain/booking/`): `book-paid-hold`, `availability`, `open-windows`, `asked-windows`, `occupancy`, `slot-times`,
  `technician-choice`, `technician-rotation`, `hold-slot`, `holds`, `hold-figures` (what a hold costs, as rows that add up), `hold-stages`, `booked-hold`, `unbooked-holds`,
  `give-back`, `bookings`, `visit-booking`, `hold-link` (a booking's payment link, made and paid), `move-in-place`, `move-order` (which of two moves of a visit stands), `public-booking`, `public-consultation`, `site-today`, `site-notices`,
  `public-waitlist`, `city-waitlist` (those who wait for a city and gave no pincode), `public-lead`, `site-visit`, `form-person`, `proposed-visits`,
  `waitlist`, `services`, `bookable-service` (the service a booking is for, a replacement among the client's choices), `remakes`, `visit-address` (whether the address given is whole and one we come to), `start-offers` (the starts a visit may be booked at, and who can take each), `drive-check` (Google's drives either side of a start), `allotment-lock` (a visit's technician a draft until the evening's lock), `replan-day` (a city's drafts re-planned to cost least), `draft-moves` (which drafts may move, who may take each, and a draft's move written), `make-room` (a start freed at booking by moving one draft), `fit-today` (a consultation closed as done becoming the fit at the door), `standings` (where a visit is, and where it stands for each technician's ring), `evening-check` (tomorrow's drives asked of Google, on the traffic when each sets off, before it is fixed), `public-booking-code` (a site booking's discount code), `made-to-order-asks` (a client's ask for a hair system made to their size, a Tasks row), `held-bookings` (a booking ops made, held on its payment link: shown, sent again, let go), `known-number` (what a form may book for a number we know), `own-patch-from-form` (a service of the client's own patch asked for on a form: its slot held, its link),
  `day-plans` (each technician's days as booking plans them), `learn-drives` (each city's drive times learned each
  night from the drives done), `driving-report` (Reports › Driving: drives planned against taken), `packages` (each package and its figures, and when its
  visits fall due), `packages-console` (a package added, changed, ordered or deleted in the console), `client-prices`
  (a first fit priced by the hair system made to the client, and any visit's price from its parts),
  `demo-to-service` (a demo changed, at the visit, into a service of the client's own hair patch), `add-ons` (add-ons such as dye on a visit: offered, held, booked), `add-on-settings` (adding and changing them), `add-ons-on-the-day` (those the technician adds at the visit)
- **Rules** (`src/policy/`): `booking`, `slot-times`, `site-booking`, `moving-a-visit`, `prepayment`, `services`,
  `visit-length`, `day-plan` (where a visit can start in a technician's day), `learned-drives` (which drives are
  learned from, and the pace a day takes), `packages` (a visit's price from its
  parts, and a package's bounds)
- **Data** (`src/config/`): `booking`, `scheduling`, `visit-types`
- **Routes** (`src/routes/`): `client/booking`, `client/changes`, `public/consultations`, `public/forms`,
  `ops/slot-times`, `ops/services`, `ops/packages`, `ops/client-package`, `ops/waitlist`, `ops/driving`
- **Screens:** `apps/app/src/booking/`, `site/src/pages/book.astro`, `apps/ops/src/driving/`
- **Tests:** `test/worker/booking/`, `e2e/app/booking.e2e.ts`, `e2e/book.e2e.ts`, `e2e/ops/book-visit.e2e.ts`,
  `e2e/ops/waitlist.e2e.ts`

### A visit, and changing it

- **Database work** (`src/domain/visits/`): `visit-status`, `visit-times`, `visit-changes`, `visit-cancel`, `visit-facts`, `visit-paid`,
  `visit-begun`, `client-visits`, `visit-stage` (where a visit not yet closed stands for the client), `ratings` (a client's stars for a visit done), `client-photo-keys`, `client-history`, `check-ins`, `next-visit`, `follow-ups`, `consultation-recap`, `one-visit`,
  `hand-close`, `lost-reasons` (why a client is not going ahead after a consultation), `finish-asks` (how a technician suggests finishing a visit), `open-proposals`, `technician-draft` (fixing drafts, and giving a draft to another technician), `visit-upkeep` (what a write to a
  visit keeps up beside it), `call-marks` (the calls a visit was booked and moved on),
  `no-show-notes`, `visit-story` (a visit's steps, for its drawer), `live-visit` (the technician's word and step, for the client), `visit-photo-links` (a visit's photographs with their links), `nudges` (the WhatsApp nudges to book the first fit, to review us on Google and to invite a friend), `hair-questions` (the questions before a visit, ADR 0385), `questions-token` (who answers them on the site's booked page, ADR 0395),
  `own-patch-messages` (the welcome and the nudge to those who wear their own),
  `demo-becomes-service` (the visit's own row as its demo becomes that service), `add-on-grows-visit` (as an add-on is added at it)
- **Rules** (`src/policy/`): `check-in`, `next-visit`, `follow-ups`, `one-visit`
- **Routes** (`src/routes/`): `client/visits`, `ops/visits`, `ops/visit-changes`, `ops/visit-lost-reason`, `ops/visit-story`
- **Screens:** `apps/app/src/visits/`, `apps/ops/src/clients/`
- **Tests:** `test/worker/booking/visit-*`, `test/worker/booking/next-visit.test.ts`, `e2e/app/changes.e2e.ts`,
  `e2e/app/next-visit.e2e.ts`

### Dispatch

- **Database work** (`src/domain/dispatch/`): `dispatch`, `not-begun` (a visit not begun past its arrival window, on Tasks and in alerts), `late-for-next` (a next visit an add-on may make late, on Tasks), `move-proposals`, `reschedule-requests` (a technician's ask that ops move a visit), `dispatch-board`, `board-drives` (the drive to each visit on the board), `day-drives` (what those and the technician's own drives are worked out from), `dispatch-landing`, `dispatch-utilisation`, `unassigned`, `technicians`, `technician-fit`, `technician-roster`,
  `technician-work`, `technician-days` (a technician's own week and home), `leave`, `leave-requests` (a technician's
  ask for leave, decided on Tasks), `blackouts`, `day-route`, `nearest`
- **Rules** (`src/policy/`): `dispatch`, `technician-work`, `start-times`, `drive-estimate`, `reach` (how far a technician goes from home)
- **Vendor** (`src/providers/`): `routes/`
- **Routes** (`src/routes/`): `ops/dispatch`, `ops/dispatch-moves`, `ops/dispatch-day`, `ops/blackouts`, `ops/technicians`,
  `ops/technician-leave`, `ops/leave-requests`, `ops/technician-phones`
- **Screens:** `apps/ops/src/dispatch/`, `apps/ops/src/technicians/`
- **Tests:** `test/worker/dispatch/dispatch.test.ts`, `test/worker/field/field-dispatch.test.ts`,
  `e2e/ops/dispatch.e2e.ts`, `e2e/ops/technicians.e2e.ts`

### Technicians' pay

- **Database work** (`src/domain/field/`): `technician-pay`, `pay-statement` (the month's pay at those rates, and its CSV), `quality` (their on-time visits and redo rate, for Me)
- **Routes** (`src/routes/`): `ops/technician-pay`
- **Screens:** `apps/ops/src/technician-pay/TechnicianPay.tsx`, `apps/ops/src/technician-pay/PayRates.tsx`,
  `apps/ops/src/technician-pay/PayForms.tsx`
- **Tests:** `test/worker/dispatch/technician-pay.test.ts`, `e2e/ops/technician-pay.e2e.ts`

### The technician's work in the field

- **Database work** (`src/domain/field/`): `tech-jobs`, `past-jobs` (the technician's own past weeks on Schedule, nothing of the clients), `job-card`, `job-payment-link` (the link a visit is paid by, as the card says it), `job-advance` (an advance on the fit, as a demo's close says it), `client-history` (a client's past visits for the technician), `step-send-backs` (steps ops sent back to the technician), `sign-offs` (the client's sign-off of a fit), `safety` (where the technician is on a visit, and their SOS), `tech-alerts`, `alert-settings` and `alert-sends` (their alerts: the inbox, the kinds on, and what the cron writes and pushes), `workable-job`, `job-events`, `job-event-bodies`,
  `job-record`, `job-use`, `consumable-shortfalls` (a job short of what its service expects, and why), `job-sheet-settings`, `tech-photos`, `visit-photos`, `photo-views`, `job-options` (a
  consultation's packages, prices and the client's try-on looks)
- **Rules** (`src/policy/`): `in-job-steps`, `piece-step`, `job-visibility`, `phone-clock`, `consumable-shortfall`, `tech-alerts`
- **Data** (`src/config/`): `job-sheet`, `pieces`
- **Routes** (`src/routes/`): `tech/`, `ops/field`, `ops/client-pieces`, `ops/job-sheet`
- **Screens:** `apps/tech/src/`
- **Tests:** `test/worker/field/`, `e2e/tech/`, `e2e/ops/job-sheet.e2e.ts`

### Inventory: what we hold, where, and what it is

- **Database work** (`src/domain/inventory/`): `stock`, `kit-requests` (a technician's ask for items), `kit-templates`, `kit-deliveries` (a kit or items sent), `kit-issued`, `kit-units`, `kit-tasks`, `not-received`, `tools`, `tool-changes`, `free-stock` (what of it may be sent to a visit), `stock-places`, `stock-lots`, `stock-leaving` (what ops move out of a place), `stock-units`, `held-pieces` (the labelled pieces at a place), `stock-transit`,
  `stock-view`, `stock-movements` (the latest, or a period's), `stock-photos`, `stock-match`, `stock-risks`, `stock-usage`, `stock-quality`, `stock-watch`,
  `stock-gap`, `low-stock`, `pieces`, `piece-use`, `made-labels` (the label a piece fitted with none is recorded under), `piece-failures`, `piece-returns`, `returned-pieces`, `kit`, `kit-check`, `kit-week`,
  `cycle-counts`, `count-tasks`, `count-labels`, `recalls`, `recall-notice`, `consumables`, `expected-use`, `hair-systems`,
  `hair-system-names`
- **Rules** (`src/policy/`): `stock`, `tools`
- **Data** (`src/config/`): `consumables`, `kit-requests`
- **Routes** (`src/routes/`): `ops/stock`, `ops/stock.places`, `ops/stock.transit`, `ops/stock.read`, `ops/stock.units`,
  `ops/stock.schemas`, `ops/stock-match`, `ops/count-tasks`, `ops/stock-usage`, `ops/recalls`, `ops/stock-quality`,
  `ops/consumables`, `ops/hair-systems`, `ops/tools`, `ops/kit-templates`, `ops/technician-kit`, `tech/kit`
- **Screens:** `apps/ops/src/stock/`, `apps/ops/src/tools/`, `apps/ops/src/kit-templates/`, `apps/ops/src/items/`, `apps/ops/src/counts/`,
  `apps/ops/src/quality/`, `apps/ops/src/usage/`, and the technician app's kit, `apps/tech/src/kit/`
- **Tests:** `test/worker/inventory/`, `e2e/ops/stock.e2e.ts`,
  `e2e/ops/consumables.e2e.ts`, `e2e/ops/tools.e2e.ts`, `e2e/ops/kit-templates.e2e.ts`, `e2e/ops/counts.e2e.ts`, `e2e/ops/quality.e2e.ts`, `e2e/ops/usage.e2e.ts`

### Purchasing: suppliers, orders and the supply plan

- **Database work** (`src/domain/purchasing/`): `suppliers`, `purchase-orders`, `order-drafts`, `letterhead`, `receipts`, `qc-points` (the checks on a hair system that arrives), `supplier-claims`,
  `supplier-scorecard`, `custom-orders`, `custom-order-po`, `order-told` (the flows told of an order called off), `forecast`, `forecast-layers`, `forecast-accuracy`,
  `supply-plan`, `supply-plan-lines`, `lead-horizon` (lead times past the forecast), `demand-events`, `stock-demand`, `kit-shortfalls` (each kit short for its technician's allotted visits),
  `stock-to-send` (what to send or order for the visits booked), `pieces-in-use` (what the visits under way are using)
- **Routes** (`src/routes/`): `ops/suppliers`, `ops/purchasing`, `ops/purchasing.schemas`, `ops/purchasing.receipts`,
  `ops/purchasing.claims`, `ops/purchasing.photos`, `ops/purchasing.scorecard`, `ops/custom-orders`, `client/custom-orders`,
  `ops/stock-forecast`, `ops/supply-plan`, `ops/demand-events`
- **Screens:** `apps/ops/src/purchasing/`, `apps/ops/src/suppliers/`, `apps/ops/src/supply-plan/`
- **Tests:** `test/worker/ops/`, `e2e/ops/purchasing.e2e.ts`, `e2e/ops/supply-plan.e2e.ts`

### Cities, their GST and what a city sets apart

- **Database work** (`src/domain/cities/`): `cities` (each city, its state and zone, where a visit, a pincode or a
  client is), `city-changes` (a city added, changed or renamed), `city-rules` (the rules a city sets for itself),
  `gst-registrations` (a state's registration, and what supplies a visit), `served-cities` (the cities and areas the
  public site says it comes to), `pincode-centres` (each pincode's centre, placed hourly), `zones` (the zones that
  group cities, one added, renamed or deleted), `city-delete` (a city nothing uses, deleted with its own settings)
- **Rules** (`src/policy/`): `city-settings`
- **Data** (`src/config/`): `gst`
- **Routes** (`src/routes/`): `ops/cities`
- **Tests:** `test/worker/ops/cities.test.ts`, `test/node/policy/gst.test.ts`

### No-shows and disputes

- **Database work** (`src/domain/no-shows/`): `no-shows`, `no-show-disputes`, `no-show-rulings`,
  `ruling-claims`, `after-a-ruling`, `door-evidence` (the note and photograph of the door a no-show is sent with)
- **Rules** (`src/policy/`): `no-show`
- **Routes** (`src/routes/`): `client/disputes`, `ops/disputes`, `ops/no-shows`, `ops/no-show-rulings`
- **Screens:** `apps/ops/src/payments/`
- **Tests:** `test/worker/field/field-no-show.test.ts`, `test/worker/money/no-show-disputes.test.ts`,
  `e2e/app/no-show-dispute.e2e.ts`, `e2e/ops/no-shows.e2e.ts`

### Money

- **Database work** (`src/domain/money/`): `payments`, `payment-links`, `one-visit-owed` (a one visit's price owed with no link), `payment-links-paid`, `client-payments`,
  `client-billing`, `refunds`, `checkout-alerts` (Checkout failing to load), `auto-refunds`, `cancel-refunds`, `credits`, `credit-reminders`, `discount-codes`,
  `discount-code-holds`, `discount-code-uses`, `discount-uses-list`, `discount-code-visits`, `discount-code-figures`,
  `requested-codes`,
  `net-revenue` (revenue, before GST and after refunds, ADR 0393), `day-money`, `payment-ledger` (Finance's ledger of payments and unpaid links), `payment-invoice` (the visit whose invoice carries what a payment paid for), `custom-order-invoice` (where a custom order's invoice stands, for the client), `custom-order-gst` (the GST within its payment), `kept-charges` (a charge kept, and a part refund with none kept, in SQL), `one-visit-money`, `price-book`, `price-lookup` (a price in force, the city's own first), `hair-system-prices` (what each hair patch sells for), `city-prices`,
  `razorpay-catch-up`, `razorpay-events` (Razorpay's events, applied from their queue), `razorpay-settlements`
  (Razorpay's payouts to the bank), `advance-links` (an advance on the fit, ADR 0432), `advance-fits` (the fit an advance is taken off), `advance-paid` (an advance's link paid), `custom-order-links`, `custom-order-payments` (a custom order's payment made
  outside Razorpay, recorded by ops), `custom-order-refunds`, `payment-refunds`, `refund-asks` (what has gone back of a payment, and each refund claimed before Razorpay is asked, ADR 0100), `system-refunds` (a refund the system owes, sent under that claim), `refunds-owed` (what it owes for an add-on, an advance or a close, until sent or left to Finance), `dropped-orders` (a payment on an order a discount code let go, given back), `upi-payments` (a visit paid by UPI at the visit, recorded by ops),
  `pay-links` (a payment link sent on WhatsApp under a token of ours, ADR 0300), `fit-approvals` (a one visit's hair
  system approved and paid for in the client's app before the fit, ADR 0358), `client-fit-approval` (what the client reads as they approve it), `fitted-price` (what a one visit's fit costs, with any add-on booked with it), `changed-demos` (what a demo changed into a service costs, and whether it is paid), `add-on-links` (an add-on added at the visit, as the client agrees to it, and its own link), `add-on-taken-off` (an add-on the technician takes off, its link closed or its money given back), `add-on-refunds` (an add-on's money going back under a receipt of its own, and every add-on gone with a visit that couldn't be serviced), `older-add-on-refunds` (refunds made before each kept whether it was an add-on's, told by their sum for Books), `link-row` (a payment link's row, the visit's own or an add-on's, its alert keys and what it pays for), `payment-link-close` (a link closed unpaid with its visit), `visit-given-back` (what a visit closed
  with nothing done gives back)
- **Rules** (`src/policy/`): `prices`, `prepayment`, `pay-by-link`, `discount-codes`, `credit-reminders`,
  `fraud-holds`
- **Data** (`src/config/`): `gst`
- **Vendor** (`src/providers/`): `payments/`
- **Routes** (`src/routes/`): `client/payments`, `client/discount-codes`, `client/fit-approvals`, `ops/payments`,
  `ops/payment-links`, `ops/credits`, `ops/discount-codes`, `hooks/razorpay`, `public/pay-links`,
  `tech/jobs.fit-approval`
- **Screens:** `apps/app/src/payments/`
- **Tests:** `test/worker/money/`, `e2e/app/checkout-policy.e2e.ts`

### Books, the accounts

- **Database work** (`src/domain/books/`): `books-*`, `receipt-supply`, `vendor-pass`, `in-books` (where Books stands with a receipt's bill or a claim's vendor credit)
- **Vendor** (`src/providers/`): `books/`
- **Tests:** `test/worker/vendors/books-*`

### Clients

- **Database work** (`src/domain/clients/`): `people`, `contact-updates` (what a CRM lead is still owed), `client-list`, `client-names` (whether a client has a name yet, and one corrected), `profile-to-tell` (the hair profile a call may be told), `consent-taken-back` (a yes taken back, or a first no), `find-clients` (part of a name or a number, as staff type it), `number-checked` (a number nobody showed to be theirs, and the record a mistyped one made), `lead-since` (since when someone is a lead, and where from), `not-a-client` (who wrote to us and is no client to be), `leads` (who is a lead, and who in Growth has them), `said-city` (the city staff set for a client), `india-cities` (every city of India, by its district), `birth-year` (the year they were born), `service-interval` (a client's own days between service visits), `current-patch` (the patch they wear that we did not supply), `fit-blanks` (what a fit leaves blank that no patch can be matched without), `merged-people` (the two rows of a client merged from two records), `merged-outside` (what each had in the CRM and Books), `merged-address` (which of their two addresses is theirs), `client-stage` (how far along a client is: lead, consulted, fitted or active), `active-clients` (each city's, package's and pincode's active clients, for Settings' tables), `client-documents` (their invoices and receipts, kept once viewed), `profile`, `fitted`, `hair-profiles`, `client-package` (the package a client is on), `worn-hair-system` (the hair system a client wears, and when its replacement opens), `own-patch` (what a client accepts before we service a patch we did not supply), `client-notes`, `staff-notes` (staff's notes on a client), `client-alerts` (what every technician reads before they start), `app-alerts` (the client's own alerts in their app, and the pushes telling it), `handoff-notes` (the note left for the next technician),
  `address-change`, `number-change`, `number-codes`, `home-prompt`, `places`, `area-names`, `service-area`, `pincode-delete` (a pincode added by mistake, deleted while nothing names it),
  `pincode-directory` (India Post's pincodes, which ops open a city from), `pincode-launches` (launches scheduled for
  a later day), `launch-runs` (those due, served by the cron on the day), `city-off` (a city switched off in Cities,
  its pincodes stopped and its launches cancelled), `pincode-reach` (a city's
  technicians, their reach from home, and its pincodes with whoever reaches each), `pincode-demand` (lookups where we
  do not serve, the next to open, and the last thirty days' launches), `launch-readiness` (what a city needs first, a pause, what stopping leaves),
  `worn-patches` (every hair patch a person has worn, ours or not), `own-patch-list` (Clients narrowed to another brand's), `patch-questions` (what the client app asks of theirs), `profile-taken`
- **Rules** (`src/policy/`): `hair-profile`, `address-change`, `number-proof`, `client-notes`, `staff-notes`, `client-record` (the limits on alerts and handoff notes), `home-prompt`,
  `area-names` (what an area may be called, and the name a post office gives it)
- **Vendor** (`src/providers/`): `geocode/`
- **Routes** (`src/routes/`): `client/me`, `client/profile`, `client/notes`, `client/hair-questions`, `client/own-patch`, `client/add-ons`, `public/hair-questions`, `ops/clients`, `ops/client-record`,
  `ops/client-photos`, `ops/client-consents`, `ops/client-address`, `ops/service-area`, `ops/pincode-directory`, `ops/pincode-launches`, `ops/pincode-reach`, `ops/pincode-demand`, `ops/hair-profile`, `ops/staff-notes`, `ops/client-alerts`, `ops/profile`,
  `public/number-codes`
- **Screens:** `apps/app/src/home/`, `apps/app/src/profile/`, `apps/app/src/questions/`, `apps/ops/src/clients/`,
  `apps/ops/src/number-changes/`, `apps/ops/src/areas/`
- **Tests:** `test/worker/app/client-*`, `test/worker/app/hair-questions.test.ts`, `test/worker/site/booked-questions.test.ts`, `test/worker/ops/ops-clients.test.ts`, `e2e/ops/clients.e2e.ts`,
  `e2e/ops/number-changes.e2e.ts`, `e2e/app/profile.e2e.ts`, `e2e/app/hair-questions.e2e.ts`, `e2e/book-questions.e2e.ts`

### Two records of one client

- **Database work** (`src/domain/merging/`): `merge` (what each record holds, and the merge), `merge-records` (every table
  that names a client, and what becomes of its rows), `merge-invites`, `merge-attribution`, `joined-profile` (their two hair
  profiles made one), `merged-files` (the invite card and the try-on looks no longer theirs), `second-number` (one taken
  off its client), `late-rows` (what reaches a merged record after)
- **Numbers** (`src/lib/`): `second-numbers` (whose a number is, and which record stands for one merged)
- **Routes** (`src/routes/`): `ops/client-edit`
- **Jobs** (`src/scheduled/`): `record-jobs`
- **Tests:** `test/worker/merging/`, `test/worker/ops/client-edit.test.ts`, `test/node/database/merging.test.ts`

### The Timeline

Everything that has happened with a person, newest first, the first tab of their page
(docs/decisions/0422-one-profile-one-timeline.md).

- **Database work** (`src/domain/timeline/`): `timeline` (every line, in order), `lines` (what each kind of line holds), `flow-message-lines` (the messages the flows sent), `consent-lines` (what they agreed to or refused), `ask-lines` (what came of a call that waited for a yes),
  `lead-lines` (the follow-up and the chats), `call-lines` (the assistant's calls), `visit-lines` (the visits, their money and custom orders), `task-people`
  (whose each task is)
- **Routes** (`src/routes/`): `ops/client-timeline`
- **Tests:** `test/worker/ops/ops-client-timeline.test.ts`

### Leads and the CRM

Everyone who reached us and was never fitted, whom Growth follow up (docs/decisions/0413-leads-for-growth.md).

- **Database work** (`src/domain/leads/`): `leads`, `lead-notice`, `lead-stages` (how far one got, and one lost),
  `lost-words` (why one may be lost), `try-again` (those lost until today), `stopped` (a STOP of theirs), `lead-steps` (where each stands now),
  `lead-owners` (who in Growth has each), `lead-contacts` (a contact logged, and the next), `next-contact` (when each is
  contacted next, and why), `lead-list` (the Leads page), `lead-tasks` (Growth's
  on the board), `call-lead` (a lead taken on a call), `lead-groups` (the people who reached us, by how far they
  got, on Growth › Cohorts), `cohort-person` and `cohort-status` (what a cohort's list shows of each, and where they
  stand), `joined` (the day each first reached us), `period-before` (the days a cohort's figures are set against),
  `last-contact` (the last time we were in touch)
- **Rules** (`src/policy/`): `leads`, `lost-leads`
- **Routes** (`src/routes/`): `ops/leads`, `ops/lead-groups`, `ops/attribution`
- **Jobs** (`src/scheduled/`): `lead-jobs`
- **Data** (`src/config/`): `crm`, `pipeline`
- **Vendor** (`src/providers/`): `crm/`
- **Jobs** (`src/queues/`): `crm-sync`
- **Screens:** `apps/ops/src/leads/`
- **Tests:** `test/worker/leads/`, `test/node/policy/leads.test.ts`, `test/dom/ops-leads.test.ts`, `e2e/ops/leads.e2e.ts`,
  `e2e/ops/lead-follow-up.e2e.ts`, `test/worker/vendors/crm-*`

### Referrals

- **Database work** (`src/domain/referrals/`): `refer-page` (what Refer reads), `referrals`, `referral-grants`, `referral-cards`, `left-cards` (the daily pass over the files no card names), `referral-messages`,
  `invite-lookups`, `channels`, `channel-grants`, `partner-statements`
- **Rules** (`src/policy/`): `referral-reward`, `invites`
- **Data** (`src/config/`): `referral-cards`, `invite-codes`, `house-card`, `card-overlay`
- **Routes** (`src/routes/`): `client/refer`, `ops/referrals`, `ops/client-referral`, `ops/referral-channels`,
  `ops/partner-statements`, `public/referral-landing`, `public/referral-reward`
- **Screens:** `apps/app/src/refer/`, `apps/ops/src/referrals/`, `site/src/pages/r/`, `site/src/islands/invite/`
- **Tests:** `test/worker/referrals/`, `e2e/app/refer.e2e.ts`, `e2e/refer-landing.e2e.ts`, `e2e/ops/referrals.e2e.ts`

### The try-on

- **Database work** (`src/domain/try-on/`): `tryon-uploads` (a photograph's one write, claimed), `tryon`, `tryon-claims`, `start-look` (its render asked for), `whatsapp-look` (a look asked for inside WhatsApp), `daily-tries` (how many a number has there in a day), `client-try-ons`, `kept-try-ons`, `refused-looks` (a look WhatsApp refused, shown once in the app),
  `photo`
- **Rules** (`src/policy/`): `tryon-delivery`, `kept-try-ons`
- **Data** (`src/config/`): `tryon`
- **Vendor** (`src/providers/`): `image/`
- **Jobs** (`src/queues/`): `render`
- **Routes** (`src/routes/`): `public/tryon-*`
- **Screens:** `site/src/pages/try.astro`, `site/src/islands/tryon/`, `apps/app/src/photos/`
- **Tests:** `test/worker/site/tryon-*`, `test/worker/app/client-try-ons.test.ts`, `e2e/try*`,
  `e2e/app/try-on.e2e.ts`

### Privacy

- **Database work** (`src/domain/privacy/`): `consents`, `booking-consents`, `deletion`, `erasure`, `erasure-statements`,
  `erasure-files`, `data-export`, `my-data-page`, `retention`, `terms-acceptances`, `own-visit-messages` (who hears about
  their own visit), `app-switches` (the consents the app shows), `reached-by` (how a cohort's member
  may be reached: WhatsApp, a call, or neither)
- **Rules** (`src/policy/`): `consents`, `account-deletion`, `retention`, `personal-data`
- **Data** (`src/config/`): `notices`, `my-data`, `legal-versions`
- **Routes** (`src/routes/`): `client/data`, `ops/erasure`
- **Jobs** (`src/scheduled/`): `retention`
- **Screens:** `apps/app/src/profile/`, `apps/ops/src/deletion-requests/`
- **Tests:** `test/worker/privacy/`, `e2e/ops/deletions.e2e.ts`

### Messages

- **Database work** (`src/domain/messages/`): `queued-messages`, `visit-messages`, `visit-message-text`, `technician-updates` (a word from the job card), `move-proposal-text`, `message-language` (English or Hindi), `template-rows` (the WhatsApp template a message goes as), `template-samples` (what fills one where it is only shown, to staff or WhatsApp's reviewers), `stop-messages`, `said-on-a-call` (what somebody says on a call of messages about the visit they book), `call-stops` (who asked not to be called), `calls-that-hold` (a call nobody has read, which holds the next one and a flow’s messages), `send-claim` (one send of a message at a time), `inbound` (what any provider reports, in one shape),
  `paced-line`, `refusal-rates` (a kind of WhatsApp refused too often)
- **Rules** (`src/policy/`): `message-pacing`, `message-refusals`, `hindi-messages`
- **Data** (`src/config/`): `message-templates`, `hindi-templates`, `message-kinds`
- **Vendor** (`src/providers/`): `messaging/`
- **Jobs:** `src/queues/messaging`, `src/scheduled/unsent-messages`, `src/scheduled/whatsapp-bridge`
- **Routes** (`src/routes/`): `public/stop-messages`, `hooks/evolution`
- **Screens:** `site/src/pages/stop.astro`
- **Tests:** `test/worker/messages/`

### The WhatsApp menu, and our forms inside WhatsApp

- **Database work** (`src/domain/whatsapp/`): `menu` (who gets it, what it answers, and sending it), `booking-form`, `look-form` and `questions-form` (what each press in a form is answered with), `form-answer`, `form-token` (whose form it is), `building-step` (Google's buildings for the booking form's address, to pick one), `look-in-chat` (a look, or why there is none, back in the chat), `after-booking` (what follows the confirmation of a visit booked in the form), `address-in-chat` (asks for the building of an address with no place on the map), `questions-in-chat` (the questions before a visit: once booked, and Answer here, pressed on the evening's message)
- **Rules** (`src/policy/`): `whatsapp-menu`, `booking-form`, `look-words`, `hindi-dates`
- **Data** (`src/config/`): `whatsapp-menu`, `whatsapp-forms`, `look-form`, `questions-form` (their words, in English and Hindi)
- **Vendor** (`src/providers/`): `form-photos` (a photograph sent in a form)
- **Routes** (`src/routes/`): `hooks/msg91`, `hooks/whatsapp-forms` (the forms' presses)
- **Scripts** (`scripts/`): `ops/whatsapp-forms` (gives WhatsApp the forms), `lib/booking-form`, `lib/look-form`, `lib/questions-form` (the forms themselves)
- **Tests:** `test/worker/whatsapp/`, `test/node/policy/whatsapp-menu.test.ts`, `test/node/policy/booking-form.test.ts`, `test/node/tooling/whatsapp-booking-form.test.ts`, `test/node/tooling/whatsapp-look-form.test.ts`, `test/node/tooling/whatsapp-questions-form.test.ts`

### The Care inbox

- **Database work** (`src/domain/care/`): `inbox` (the list of chats), `file-inbound` (a message filed in its chat), `chat-thread` (one chat in full), `chat-photos` (the photographs in a chat), `instagram` (what came on Instagram), `instagram-client` (its account linked to a client, or saved as someone new), `automatic-messages` (what we send by ourselves, in the chat), `waiting-chats` (the chats waiting on us, and which come first), `message-alerts` (whose phones ring for them), `chat-opened` (the chat a client's words open, from WhatsApp or the app), `replies`, `care-people` (each client's named Care person), `chat-tasks` (a chat past its reply-by time, on Tasks), `undelivered-messages` (a message WhatsApp refused, on Tasks), `after-hours` (the answer to a message sent while Care are off), `cover` (the team's days off and who covers them), `city-matters` (what Care send to a client's city), `leads-from-chats` (whoever writes made a lead), `mark-not-a-client` (who is no client to be), `quick-replies` (saved answers), `remedies` (free visits Care give, and their approval), `care-numbers` (whether the same-day promise holds), `app-reports` (something wrong told from the app), `issue-log` (the client's reports with their state and thread), `report-photos` (the photographs sent with them), `chat-archive` (a client's thread quiet a year, moved to the backups bucket)
- **Vendor** (`src/providers/`): `instagram`, `photo-read`
- **Routes** (`src/routes/`): `ops/conversations`, `ops/conversations.account` (an Instagram chat made a client's), `ops/message-alerts` (the banner, the count and the phones that ring), `ops/care-people`, `ops/care-rota`, `ops/city-matters`, `ops/quick-replies`, `ops/remedies`, `ops/care-numbers`, `hooks/evolution` (files what clients write), `client/problems`
- **Screens:** `apps/ops/src/care/` (Messages, the thread, its client panel, City matters, remedies, quick replies, the Care team and its numbers)
- **Jobs:** `src/scheduled/care-jobs`
- **Tests:** `test/worker/care/`, `test/dom/ops-messages.test.ts`, `test/dom/ops-care-numbers.test.ts`, `e2e/ops/messages.e2e.ts`

### Frappe HR

- **Database work** (`src/domain/hr/`): `employees` (joiners and leavers from Frappe), `leave-push` (leave recorded here, sent to Frappe), `leave-statements` (its SQL, a statement for each table), `leave-pull` (leave entered in Frappe, recorded here), `attendance` (each technician's day from their visits, as Frappe's check-ins), `payroll-inputs` (a month's pay, sent to Frappe's payroll), `month-pay` (what visit pay and holiday pay come to, by what the payslips say), `pay-lines` (a line of pay, dated for leavers, taken back at nothing, checked against the payslip), `pay-tally` (a send, counted person by person), `claims` (payroll's sends and postings, one run at a time), `reimbursements` (approved Zoho Expense reports, paid with salary), `reimbursement-months` (the one month each report belongs to), `payroll-books` (the month's payroll as one Books journal), `payroll-post` (that journal and the payout posted to Books), `reconcile` (the hourly pass over what Frappe changed), `weekly-off` (each person's weekly off, as Frappe's holiday lists), `tasks` (what the sync cannot settle, on Tasks)
- **Routes** (`src/routes/`): `hooks/frappe` (Frappe's signed webhook)
- **Providers:** `src/providers/hr/` (Frappe HR's API, and the stand-in), `src/providers/expense/` (Zoho Expense, on Books' Zoho client)
- **Tests:** `test/worker/hr/`, `test/node/tooling/frappe-setup-plan.test.ts`

### Reports

- **Database work** (`src/domain/analytics/`): `nightly` (the copy Zoho Analytics reads, once a night), `acquisition` (the Funnel page's figures), `marketing` (what each channel, campaign and ad cost and brought), `marketing-sources` (the Marketing page's spend by day, the sources side by side, and what Google and Meta say of each ad), `marketing-people` (the people behind one of its counts), `funnel-steps` (its steps from lead to fitted), `lost-leads` (why leads were lost, by source and city), `usage-choice` (whether a client's use of the app is measured), `usage-key` (the key PostHog measures a person under), `usage-facts` (what PostHog keeps of each client), `usage-sends` (the milestones sent to PostHog), `usage-forget` (clients PostHog is told to forget), `usage-cohorts` (the cohorts Growth marks for the console, and who is in each), `usage-console` (what the console shows of them, and of a client's use), `cohort-sends` (Growth's WhatsApp messages to a cohort's members),
  `target-progress` (how far each city has come towards the month's targets), `rows`
  (what each of its tables holds), `capacity` (each technician's day, from the dispatch board), `message-days`,
  `care-cases` (grievances and tasks, opened and closed), `leads`, `spend` (offline spend, partner payments and
  invites' free visits), `client-months` (where each client stood each month), `stock` (the stock ledger, and each week's position),
  `credits` (free visits given, used and owed), `pieces` (each hair system fitted, and the areas), `targets`, `access` (who may read what, from the Staff list),
  `client-key` (a client as the copy knows them), `site-sessions` (the site's visits by the day, read from GA4 each hour)
- **Database work** (`src/domain/money/`): `spend` (spend by the day, typed on the Spend page), `ad-figures` (each ad's figures by the day, kept beside its campaign's cost), `ad-spend` (what our
  ads cost, read from Google and Meta each hour), `spend-import` (an ad account's CSV), `campaign-cities` (the city a
  campaign's cost and clients count in), `standard-costs` (what each hair system costs us)
- **Rules** (`src/policy/`): `channels` (how a lead found us, and a campaign's city), `client-standing` (active,
  lapsed or lost)
- **Routes** (`src/routes/`): `ops/spend`, `ops/funnel`
- **Screens:** `apps/ops/src/spend/`
- **Vendor** (`src/providers/`): `warehouse/` (Supabase's Postgres, or the stub), `ad-spend/` (Google Ads' API and
  Meta's Marketing API, read only, and GA4's Data API for the site's visits)
- **Jobs:** `src/scheduled/analytics.ts`
- **Schema:** `warehouse/migrations/`, applied by `scripts/ops/warehouse-migrate.ts`
- **Tests:** `test/worker/jobs/analytics-nightly.test.ts`, `test/node/api/warehouse-postgres.test.ts`

### Attribution and conversions

Where each client came from, and what Google and Meta are told (docs/decisions/0288-attribution-and-conversions.md,
docs/tracking.md).

- **Database work** (`src/domain/attribution/`): `visitors` (each browser the site's cookie names, and its WhatsApp
  reference), `touches` (every landing, chat and call, its channel, and whose it is), `attribution` (each person's
  first and last touch and channel, what they told ops, and stopping their sharing), `page-visit` (a page's landing),
  `lead-touch` (a lead's touch), `chat-touch` (a chat's reference or ad), `lost-again` (a lead lost who writes to us again),
  `conversion-upkeep` (the conversions a visit's or a payment's write brings about), `usage-events` (the milestones
  PostHog hears of, recorded beside the same writes), `conversions` (a lead's),
  `conversion-sends` (each sent to Meta and Google, tried again on failure), `retarget-signals` (a try-on's look
  shared, sent to Meta and GA4 for retargeting), `backfill` (old leads' touches, and what
  retention lets go), `heard-from-task` (the Tasks board's How they heard of us), `person-link` (the one
  campaign link a person counts on), `link-tag` (ops' tag of a person to one), `audiences` (clients whose first fit
  was paid, on Google's and Meta's lists of our clients)
- **Database work** (`src/domain/growth/`): `campaign-links` (society activations and offer links, their costs, and the
  discount they carry), `campaign-link-delete` (a link deleted while it has converted no one), `link-people` (the
  people a link counts), `unlinked-people` (those on none, referred or not)
- **Rules** (`src/policy/`): `channels`, `heard-from` (what a client may say, and what their channel says for
  them), `campaign-links` (the tags and the links), `robots` (whose visits count as nobody's)
- **Data** (`src/config/`): `ref-tokens`, `visitor-cookie`, `conversions`, `conversion-settings`
- **Vendor** (`src/providers/`): `conversions/` (Meta's Conversions API, Google's Data Manager API, or the stub)
- **Routes** (`src/routes/`): `public/visits` (a landing, and a campaign link's landing), `public/lead`,
  `ops/attribution`, `ops/campaign-links`
- **Screens:** `apps/ops/src/campaign-links/`, `apps/ops/src/clients/FoundUs.tsx`, `apps/ops/src/clients/CallLead.tsx`,
  `site/src/lib/visit.ts`, `site/src/lib/contact-clicks.ts`
- **Jobs:** `src/scheduled/conversions.ts`
- **Tests:** `test/node/policy/channels.test.ts`, `test/node/api/lib-ad-match.test.ts`, `test/worker/attribution/`

### The Words page

- **Database work** (`src/domain/words/`): `catalogue`, `words`, `publish`, `message-wording`
- **Rules** (`src/policy/`): `word-checks`
- **Data** (`src/config/`): `words.json`, which npm run words writes from the site's copy and the after-hours reply
- **Routes** (`src/routes/`): `ops/words`, `public/site-words`
- **Build:** `scripts/lib/site-words.ts` reads the published words for a site build; `site/src/lib/published-words.ts`
  lays them over the copy; `.github/workflows/site-words.yml` rebuilds staging's site after a publish
- **Tests:** `test/worker/words/words.test.ts`, `test/node/words/`, `test/node/policy/word-checks.test.ts`

### New words for the flows' messages

- **Database work** (`src/domain/messages/`): `flow-messages` (which messages may have new words), `words-in-time` (whether words are true of when the flows in force send them), `own-messages` (the messages ops write themselves), `own-words` (what the words of one begin from), `wordings` (each version and where it stands), `wording-edits` (given, changed and approved), `wordings-at-whatsapp` (sent to WhatsApp, and its answers read), `wordings-let-go` (given up, or left for the ones before), `wording-in-force` (the words a send uses), `wording-gone` (ended where WhatsApp has them no more), `wording-reasons` (a refusal in words), `template-form` (a text's columns, checked)
- **Rules** (`src/policy/`): `word-checks`
- **Provider** (`src/providers/messaging/`): `msg91-templates`, `template-payload`
- **Routes** (`src/routes/`): `ops/message-words`, `ops/step-tests`
- **Jobs** (`src/scheduled/`): `flow-jobs`
- **Tests:** `test/worker/messages/wordings.test.ts`, `test/worker/messages/wordings-at-whatsapp.test.ts`, `test/worker/messages/wordings-sent.test.ts`, `test/worker/messages/wordings-gone.test.ts`, `test/worker/messages/message-words-routes.test.ts`

### The flows of messages

- **Database work** (`src/domain/flows/`): `flows` (each flow with its versions, checked as it is read), `publish-words` (what publishing asks of the words ops wrote), `call-wordings` (a call step's words, their versions and approval), `kinds-now` (the kinds a call may be of), `call-standing` (which of them clients hear, and which wait), `call-words-in-flow` (changed, approved, given up or gone back to, with the flow's draft), `held-message` (a message whose words the console reads and changes, with the flows that send it), `own-sends` (a queued message ops wrote, looked at again as it goes), `still-goes` (whether its step would still go then), `step-messages` (what each message of a flow says, for the console), `timed` (a job's pass over the timed flows), `pass` (one pass of a flow: who enters, who is walked, what goes), `open-runs` (the runs a pass walks), `runs` (the writes, each once), `run-places` (the version a run is on, and where it stands), `placing` (people from before a flow began, put in it by hand), `coming` (who has started a flow and has no run yet, counted for the console), `moving` (clients moved as things change), `once-an-evening` (one reminder of a visit a day, whichever flow sends it), `promotions` (which messages are promotional, and one a day), `promotion-hours` (the hours they go in), `late-messages` (one that waited for a call, asked again as it goes), `making` (a flow added, copied or renamed), `first-publish` (what a flow never published lacks), `after-messages` (the steps ops added after a message that goes at once), `following-visits` (a call whose visit is moved), `sources` (every timed flow's reads in one list),
  `drafts` (a flow's draft kept, discarded and published), `draft-state` (what a draft changes, and what stops it), `switching` (a flow switched off and on), `switched-off` (whether a message that goes at once is off), `served` (the waits each job serves), `first-wait` (when someone starts a flow that begins ahead of its moment), `wait-ends` (when a wait for an event is over),
  `step-kinds` (what a step can do, and whether it may), and what each timed flow is entered from and reads: `visit-day`, `after-visit`, `own-patch`, `next-service`, `credits-ending`;
  for a flow ops made: `made-flows` (as it runs, each minute), `event-starts` (who starts it), `event-records` (the record each start is read from), `made-facts` (what it may ask of them), `publishing` (put in force, or deleted), `sharing` (the flows that start from the same thing)
- **Rules** (`src/policy/`): `flows` (what a flow may hold, and what is wrong with one), `flow-walk` (what a run does next), `flow-place` (the same for a run that holds a place), `flow-changes` (what may move a client), `flow-lengths` (a wait's length, or its setting), `flow-times` (when a wait has come), `flow-edits` (what an edit may not do), `flow-checks` (what a publish checks), `flow-diff` (what a draft changes) and `flow-skips` (the waits that skip past what it changes), `flow-moments` and `flow-answers` (what is known of who is in a flow), `flow-settings` (the settings a flow holds), `flow-daytime` (the hours a wait may end in), `flow-asks` (what a call is to find out), `flow-starts` (what may start a flow, and which share a start), `person-limits` (how much one person gets a day)
- **Jobs** (`src/scheduled/`): `flow-jobs`, `nudge-jobs`
- **Routes** (`src/routes/`): `ops/flows`
- **Tests:** `test/worker/flows/`, `test/node/flows/`, `test/node/policy/flows.test.ts`

### The flows' AI calls

A flow's step that calls someone, whoever places it (docs/decisions/0441-calls-in-the-flows.md).

- **Database work** (`src/domain/calls/`): `calls` (the writes), `reviewing-calls` (each team's list, a call whole and what is said of it), `calls-counted` (how a call counts in its week, and the tally left of one erased), `call-weeks` (each kind's weeks), `told-of-calls` (what a line says of one made to us), `keeping-callers` (a caller to play, kept from a call), `placing-tries` (one of the team rung by words not live, with a caller to play: who may be, and its row), `ringing-tries` (the ring itself), `ending-tries` (what each came to, read every minute), `kind-tries` (how a kind's callers did, which an approval is held to), `who-may-be-called` (someone not stopped, on a number they proved or Growth said yes to), `call-asks` (the calls that wait for a yes, asked and ended), `ask-task` (Growth's task for one, and what it is decided by), `decide-ask` (Growth's answer; the first stands), `placing-calls` (each minute's work: read back, then place), `what-is-known` (what a call is told of its person, by the details its kind picks) and `known-money` (what they owe, paid and bought), a day of either as `day-said` writes it, `ending-calls` (a call that can ring nobody any more, ended), `call-tasks` (what the calls leave Care), `calls-heard` (the calls made to us, found in the provider's list), `settling-calls` (what came of each: its person, a lead, a stop), `who-is-calling` (what the assistant is told of a call to us before it speaks), `whose-call` (whose call the provider asks something of us on), `demo-on-a-call` (the free times it may offer), `booking-on-a-call` (a demo booked while it goes on), `moving-on-a-call` (their visit moved while it goes on), `late-yeses` (what somebody was told WhatsApp will confirm), `late-yes-tasks` (those who have no such visit, for Care), `came-of-calls` (what came of the visits asked for on a call), `our-line` (the number the assistant answers), `our-numbers` (which numbers are ours), `call-rules` (what ops set for calls to us), `setting-call-rules` (a change of it), `test-calls` (a call's words tried on one of the team, and what came of it), `calls-never-rung` (the flows whose call the hours leave no time for), `call-kinds` (the kinds of call, each with its versions), `call-kind-changes` (a kind added, changed, approved, retired), `call-kind-record` (what the record keeps of each), `kind-uses` (the flows that use one), `call-agents` (the agent each kind's calls go by), `keeping-agents` (brings one in step with its kind), `checking-agents` (the daily look at them all), `putting-right` (one held against what its calls go by, and put back), `agent-edits` (what somebody changed, kept to read), `hearing-stops` (no call goes that a wish to stop would not be heard on), `agent-standing` (what a kind's page says of its agent, and trying again)
- **Rules** (`src/policy/`): `calls` (what a call can come to, its answers, and which are tried again), `call-tries` (which test call counts, and how the new words did against the old), `call-rules` (what may be set for calls to us), `words-to-us` (what the assistant that answers them is told)
- **Routes** (`src/routes/`): `hooks/calls`, `hooks/callers`, `hooks/call-bookings`, `ops/call-rules`, `ops/call-words`, `ops/call-words.tests`, `ops/call-kinds.tries`
- **Tests:** `test/worker/calls/`, `test/node/policy/calls.test.ts`

### The call library

What the AI calls answer from: our own item, and the files ops add (docs/decisions/0454-the-call-library.md).

- **Database work** (`src/domain/calls/`): `library` (what it holds), `library-changes` (added, replaced, retired), `library-files` (the originals), `library-own` (our own item, made again), `library-site` (what that item says), `kind-library` (the files a kind of call uses)
- **Rules** (`src/policy/`): `library`, `library-rules` (Settings, in words), `price-figures`
- **Data** (`src/config/`): `library.json`, which npm run words writes from the site's copy
- **Routes** (`src/routes/`): `ops/library`
- **Jobs** (`src/scheduled/`): `record-jobs`
- **Tests:** `test/worker/calls/library.test.ts`, `test/worker/calls/library-routes.test.ts`, `test/node/words/library-catalogue.test.ts`

### Ops' own work

- **Database work** (`src/domain/ops/`): `needs-a-hand`, `alert-names`, `tasks`, `task-queues` (the board's queues), `custom-order-tasks` (a paid custom order's order to send and piece to fit), `patch-tasks` (a patch we did not supply, near its end), `fit-details-tasks` (a fit booked with their size, colour or density blank), `task-facts` (what each task turns on),
  `task-reach` (whose cities each is in), `task-closures`, `task-owners`, `task-snoozes`, `staff-tasks` (tasks written by hand), `grievances`, `activity`, `activity-areas` (each entry's area, and what it did), `staff`, `staff-mobiles` (whom a test may go to), `test-send` (a message tried on one of the team),
  `task-spans` (when each task opened and closed), `task-exits` (how and by whom each left the board), `task-clearing` (what an action cleared of one client's tasks), `tasks-done` (the tasks that left the board, for Done on Tasks), `targets` (each month's plan, city by city), `roles` (the business's
  own roles and who holds which, at a place), `last-admin` (the last national Admin, kept in the write itself)
- **Rules** (`src/policy/`): `tasks`, `alerts`, `client-errors`, `grievances`, `ops-settings`, `console-routes`, `route-need`, `access`,
  `decision-reasons`, `areas`, `roles`, `role-edits`, `decide`
- **Routes** (`src/routes/`): `ops/alerts`, `ops/tasks`, `ops/grievances`, `ops/settings`, `ops/staff`,
  `ops/whoami`, `ops/storage`, `ops/activity`, `ops/targets`, `ops/roles`
- **Screens:** `apps/ops/src/tasks/`, `apps/ops/src/grievances/`, `apps/ops/src/settings/`, `apps/ops/src/activity/`,
  `apps/ops/src/targets/`
- **Tests:** `test/worker/ops/`, `e2e/ops/tasks.e2e.ts`, `e2e/ops/grievances.e2e.ts`, `e2e/ops/settings.e2e.ts`,
  `e2e/ops/staff.e2e.ts`

### Signing in

- **Database work** (`src/domain/sign-in/`): `login`, `sessions`, `one-time-codes`, `rate-limit`
- **Rules** (`src/policy/`): `one-time-code`, `rate-limits`
- **Data** (`src/config/`): `limits`
- **Vendor** (`src/providers/`): `codes`, `turnstile`, `cloudflare-access`
- **Routes** (`src/routes/`): `client/auth`, `client/sessions`, `tech/auth`
- **Screens:** `apps/app/src/login/`, `apps/tech/src/login/`
- **Tests:** `test/worker/app/client-auth.test.ts`, `test/worker/app/client-sessions.test.ts`,
  `test/worker/app/one-time-codes.test.ts`, `test/worker/field/tech-auth.test.ts`, `e2e/app/login.e2e.ts`

### The platform

- **Database work** (`src/domain/platform/`): `audit` (the audit log every write adds to), `audit-actions` (every action it records), `put-back` (what staff took off, put back by Undo), `alerts`, `hook-alerts` (a webhook refused at our door), `road-drives` (Google's drives between pins, kept a day), `vendor-breakers` (a vendor held off while it keeps failing), `ops-settings`
  (the Rules every module reads), `cron-runs`, `backups`, `maintenance`, `storage-meter`, `ceilings`, `test-records`,
  `enqueue`
- **Rules** (`src/policy/`): `database-size`, `storage-share`, `launch`, `staging-test-records`
- **Jobs:** `src/scheduled/`, `src/queues/consumer`
- **Routes** (`src/routes/`): `health`
- **Tests:** `test/worker/jobs/`, `test/worker/platform/`

## Your first change

Say the rule for deleting an account changes: a request must now be decided within a different number of days.
Here is how to find everything that change touches.

1. **Find the rule.** The map puts deletion under Privacy, and its rules in `src/policy/account-deletion.ts`. The
   number is `DELETION_DECIDED_WITHIN_DAYS`.
2. **Find who reads it.** Search for the name:

   ```sh
   git grep -n DELETION_DECIDED_WITHIN_DAYS -- src apps site
   ```

   `src/domain/privacy/deletion.ts` alerts ops a few days before the deadline. `src/policy/tasks.ts` gives the ops task its
   deadline.

3. **Find the words that state it.** Copy says the number in words, so searching for the name misses it. Search for
   the number in the content files instead: `apps/app/src/content/`, `site/src/content/` and
   `apps/ops/src/content/`. The decision behind it is `docs/decisions/0049-dpdp.md`.
4. **Change the tests.** `test/node/policy/policy-account-deletion.test.ts` and
   `test/node/site/site-content.test.ts` pin the number. `test/worker/privacy/erasure.test.ts` ages a request past
   the alert. Run just those:

   ```sh
   npx vitest run --project node test/node/policy/policy-account-deletion.test.ts test/node/site/site-content.test.ts
   npx vitest run --project worker test/worker/privacy/erasure.test.ts
   ```

5. **Open the pull request.** `src/policy/account-deletion.ts` is personal data, so the pull request waits for the
   `reviewed` label (`SENSITIVE_PATHS` in `scripts/lib/auto-merge.ts`), which whoever lands it gives once they have
   read it through (CONTRIBUTING.md, "When a person must look"). CI runs everything else.

## What changes without a release

Prices, slot times, the hold's length, services, discount codes and many other settings are ops' to change in the
console's Settings, not yours in code. `src/policy/ops-settings.ts` lists each one with its limits. Check there before
changing a number in code.
