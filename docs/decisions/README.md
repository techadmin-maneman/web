# Architecture decision records

Every decision this repository was built on, oldest first. A record says what was decided and why, and is not rewritten to say something else: a later record changes it, and says so in its own header (ADR 0001). **Changed by** gathers those later records, from either side, so an old record's reader knows to read on. How each part of the business works today, with the few records that still govern it, is on its page in [how it works](../how-it-works/README.md).

This file is written by `npm run adr-index` from the records' own headers, and `test/node/tooling/adr-index.test.ts` fails until it is run after a record is added or its status changes. A record names its topic in its header, `- Topic:` and one of the headings below, and the test fails on one that does not. The next free number is 0483. 0090 and 0091 and 0356 and 0447 and 0452 and 0456 and 0458 were taken for records never written, and stay unused.

## By topic

### Platform

- [0001](0001-record-architecture-decisions.md) Record architecture decisions
- [0002](0002-repository-layout-and-tooling.md) Repository layout and tooling
- [0003](0003-environment-identity-guard.md) Environment identity guard
- [0004](0004-routing-and-hostnames.md) Routing and hostnames
- [0005](0005-environment-isolation-in-wrangler-config.md) Environment isolation in the wrangler config
- [0006](0006-deployment-pipeline.md) Deployment pipeline (superseded)
- [0007](0007-platform-constraints.md) Platform facts that block M1's definition of done
- [0008](0008-owner-decisions-on-platform-constraints.md) Owner decisions on the platform constraints
- [0009](0009-stay-inside-cloudflare-free-tier.md) Stay inside Cloudflare's free tier
- [0010](0010-applying-triggers.md) Applying triggers
- [0023](0023-launch-hardening.md) Launch hardening: headers, analytics, budgets
- [0025](0025-phase-2-conflicts-register.md) Phase 2: the conflicts register
- [0026](0026-hosts-and-surfaces.md) Hosts and surfaces
- [0037](0037-shared-packages.md) Shared packages: the brand first
- [0039](0039-phase-2-budget.md) The Phase 2 budget on the free plan
- [0043](0043-client-app.md) The client app: build, Worker and policy
- [0067](0067-alerts-and-silent-failures.md) A failure that needs a person reaches one, once, with the IDs to act on
- [0075](0075-tests-held-to-the-contract-and-the-local-stack.md) Tests held to the API's contract, and the whole system on a laptop
- [0076](0076-one-ui-layer-and-one-api-client.md) One component layer and one API client for the front ends
- [0077](0077-a-token-scale-written-once.md) A token scale written once, and names for what a value is for
- [0093](0093-the-storage-meter.md) The storage meter, the photograph upload limit, and thumbnails made on the phone
- [0097](0097-staging-logins-open-reminders-fenced.md) Staging logins open, reminders fenced
- [0112](0112-workers-paid.md) Workers Paid
- [0121](0121-the-site-and-the-app-book-with-the-same-parts.md) The site and the app book with the same parts
- [0146](0146-the-nightly-analytics-copy.md) The nightly analytics copy
- [0148](0148-the-channel-rule.md) The channel rule
- [0151](0151-retention-figures.md) Retention figures
- [0153](0153-supply-and-credits-in-the-copy.md) Supply and credits in the copy
- [0194](0194-the-build-on-workers-paid.md) The build on Workers Paid
- [0195](0195-the-cron-a-job-at-a-time.md) The cron a job at a time
- [0196](0196-long-work-in-workflows.md) Long work in Workflows
- [0198](0198-cities-as-data.md) Cities as data
- [0199](0199-derived-state-in-the-domain.md) Derived state in the domain
- [0200](0200-staging-tenants-of-its-own.md) Staging's tenants of its own
- [0205](0205-the-pipeline-as-it-runs.md) The pipeline as it runs
- [0207](0207-closed-chats-archived.md) Closed Care threads are archived out of D1
- [0275](0275-the-apps-phase-2-pairs-retired.md) The apps' Phase 2 fidelity pairs retired
- [0277](0277-alerts-that-come-sooner.md) Alerts that come sooner
- [0281](0281-the-consoles-first-load-counts-today.md) The console's first load counts Today, and Today holds its room
- [0284](0284-the-first-screen-and-the-precache.md) A phone app's budget counts its first screen, and its precache has a ceiling of its own
- [0286](0286-the-icons-are-the-mark.md) The browser's and the home screen's icons are the mark
- [0288](0288-attribution-and-conversions.md) Attribution and conversions
- [0295](0295-the-consoles-first-load.md) The console's first load is held to 175 KB
- [0312](0312-the-consoles-favicon-everywhere.md) The console's favicon, everywhere
- [0324](0324-the-weekly-dashboard.md) The weekly dashboard
- [0345](0345-click-to-whatsapp-conversions.md) Click-to-WhatsApp ads' conversions
- [0351](0351-a-campaign-links-landing.md) A campaign link's landing
- [0352](0352-metas-cookies-as-sent.md) Meta's cookies when sent, and what Google Ads imports
- [0354](0354-deleting-links-that-converted-no-one.md) Deleting a campaign link that converted no one
- [0355](0355-converted-clients-audiences.md) Converted clients lists on Google and Meta
- [0362](0362-tryon-look-shared.md) A try-on look shared, a retargeting signal and never a lead
- [0365](0365-posthog.md) PostHog measures the site and the client app
- [0366](0366-posthog-cohorts-in-the-console.md) PostHog's cohorts in the console
- [0367](0367-messaging-a-cohort.md) Messaging a cohort
- [0369](0369-glyphs-from-lucide.md) Glyphs from Lucide: four in the house set, and the console's navigation
- [0382](0382-every-icon-lucides.md) Every icon Lucide's
- [0389](0389-how-they-heard-of-us-from-the-channel.md) How they heard of us, from the channel
- [0390](0390-a-clients-name-and-number-in-posthog.md) A client's name and number in PostHog
- [0391](0391-cohorts-before-a-booking.md) Cohorts of people who have not booked yet
- [0398](0398-staging-sends-meta-nothing.md) Staging sends Meta nothing
- [0399](0399-one-tap-on-an-ad-one-landing.md) One tap on an ad is one landing
- [0400](0400-ad-spend-from-the-ad-accounts.md) Ad spend from the ad accounts
- [0403](0403-the-other-ads.md) The ads neither Google nor Meta sells, and e-mail
- [0409](0409-the-new-logo.md) The new logo
- [0421](0421-one-campaign-link-a-person.md) One campaign link a person, and ops' tag over it
- [0423](0423-cohorts-by-the-day-they-joined.md) Cohorts by the day people joined, and where each stands
- [0459](0459-one-page-for-every-part.md) Every shared part stands on one page, and its picture is compared
- [0462](0462-one-sheet-one-drawer-one-menu.md) One sheet, one drawer, one menu
- [0463](0463-one-of-each-box.md) One of each box, tick, dot, switch and count
- [0464](0464-one-message-one-question.md) One message, one question, one notice
- [0468](0468-one-calendar-one-of-each-choice.md) One calendar, one of each choice
- [0469](0469-a-second-tap-is-the-firsts.md) A second tap is the first one's
- [0474](0474-one-undo-at-a-time.md) One Undo at a time

### Booking and visits

- [0034](0034-clash-check.md) The clash check
- [0035](0035-window-slot-map.md) The window-to-slot map
- [0040](0040-phase-1-alignment.md) Phase 1 aligned with Phase 2: the evening window, and "consultation"
- [0045](0045-self-serve-booking.md) Self-serve booking and prepayment
- [0046](0046-moving-and-cancelling.md) Moving and cancelling a visit
- [0051](0051-booking-from-the-site.md) Booking from the site is the landing's booking
- [0057](0057-one-payment-per-tap.md) One payment per tap
- [0058](0058-one-tap-per-intent.md) One tap per intent
- [0063](0063-the-asked-window.md) The asked window and the offered one
- [0068](0068-a-paid-hold-is-kept.md) A paid hold is kept
- [0079](0079-an-address-before-a-slot.md) An address before any slot
- [0081](0081-the-site-takes-the-address.md) The site takes the address before it books
- [0085](0085-services-ops-can-edit.md) Services ops can edit
- [0086](0086-the-next-visit-is-offered.md) The next visit is offered, and the client books it
- [0102](0102-window-times.md) The window times in the console
- [0105](0105-a-consultation-and-fit-in-one-visit.md) A consultation and fit in one visit
- [0111](0111-a-technician-never-takes-two-visits-in-a-row.md) A technician never takes two visits in a row
- [0115](0115-a-move-to-another-day-waits-for-the-client.md) A move to another day waits for the client
- [0116](0116-book-asks-for-the-name-and-number-first.md) /book asks for the name and number first
- [0117](0117-a-technician-takes-visits-in-their-own-city.md) A technician takes visits in their own city
- [0118](0118-booking-never-dead-ends.md) Booking never dead-ends
- [0119](0119-blackouts-by-city-and-trained-fitters.md) Blackouts by city, and trained fitters
- [0210](0210-booking-by-start-time.md) Booking by start time
- [0211](0211-packages.md) Packages
- [0223](0223-reach-from-home.md) Reach from home, drawn on the city's map and checked at the address
- [0252](0252-client-app-redesign.md) The client app redrawn: four tabs, the profile, and the client's look
- [0253](0253-replacement-when-due-and-change-of-hair-system.md) Changing hair system at the replacement booking, and when a replacement is booked
- [0256](0256-fit-guarantee-setting.md) The fit guarantee's days as a setting, and a claim as a Tasks row
- [0278](0278-a-technician-in-training-takes-no-visits.md) A technician in training takes no visits
- [0287](0287-a-start-googles-drive-refused-is-not-offered.md) A start Google's drive leaves no room for is not offered again
- [0289](0289-who-takes-a-visit.md) Who takes a visit: a radius in km, an overflow ring, and the least cost
- [0290](0290-allotted-the-evening-before.md) A visit's technician is fixed the evening before
- [0292](0292-room-made-at-booking.md) Booking moves a draft to make room
- [0293](0293-steering-booking-times.md) Clients are steered to the times that drive least
- [0294](0294-learned-drive-times.md) Drive times are learned from our own drives
- [0297](0297-drafts-off-a-day-that-no-longer-fits.md) A draft its day no longer fits is moved, and two cities are checked a run
- [0299](0299-fit-today.md) Fit today: a consultation becomes the fit at the door
- [0348](0348-a-replacement-is-a-new-hair-system.md) A replacement is priced as a new hair system
- [0363](0363-the-number-proved-and-the-area-first.md) The number proved and the area on /book's first page
- [0370](0370-the-site-books-only-a-start-time.md) The site books only a start time
- [0406](0406-service-your-own-patch.md) Service your own patch
- [0417](0417-the-form-finds-the-building.md) The booking form inside WhatsApp finds the building on Google
- [0425](0425-clients-who-wear-their-own-hair-patch.md) Clients who wear their own hair patch
- [0429](0429-a-clients-own-service-interval.md) A client's own service interval
- [0430](0430-book-from-today.md) Book from today, with no counts
- [0431](0431-add-ons.md) Add-ons on a service visit, a first fit or a replacement

### Field work

- [0028](0028-photographs-from-the-app.md) Photographs from the technician app
- [0032](0032-fsm-mirror.md) The FSM mirror, and Books documents (superseded)
- [0036](0036-geocoding.md) Geocoding, for the check-in's geofence
- [0038](0038-offline-writes.md) The technician app's offline writes, and what they write to FSM
- [0052](0052-technician-sessions.md) Technician sessions, devices and the day-before unlock
- [0053](0053-the-technician-app-offline.md) The technician app offline: the outbox, the device and the camera
- [0054](0054-address-capture.md) Capturing an address: the fields, the pin, and the way to the door
- [0062](0062-leave-on-the-dispatch-board.md) Leave on the dispatch board
- [0064](0064-converting-a-request.md) Converting a Request by API (superseded)
- [0065](0065-a-technicians-writes-reach-fsm.md) A technician's writes reach FSM, in order, on a clock we can hold him to
- [0069](0069-dispatch-under-concurrency.md) Dispatch under concurrency
- [0087](0087-consumables-and-stock.md) Consumables and their stock, and the job sheet, set in the console
- [0095](0095-a-booking-fsm-refuses-is-held.md) A booking FSM refuses is held, not refunded (superseded)
- [0098](0098-the-door-in-fsms-address.md) The door in FSM's service address (superseded)
- [0099](0099-the-clients-note-in-fsm.md) The client's note in FSM (superseded)
- [0101](0101-phase-1s-path-into-fsm-removed.md) Phase 1's path into FSM is removed, and no booking carries a Request (superseded)
- [0106](0106-a-clients-hair-profile.md) A client's hair profile: the fit spec and their history
- [0110](0110-field-work-without-fsm.md) Field work without Zoho FSM
- [0113](0113-fsms-columns-go.md) FSM's columns go
- [0122](0122-technician-pay-per-visit.md) Technician pay per visit
- [0149](0149-lost-reasons.md) Lost reasons
- [0155](0155-the-stock-place-tree.md) The stock place tree
- [0156](0156-hair-systems-in-stock.md) Hair systems in stock
- [0157](0157-lots-and-expiry.md) Lots and expiry
- [0158](0158-transfers-in-transit.md) Transfers in transit
- [0159](0159-stock-views-and-expiry.md) Stock views and expiry
- [0160](0160-demand-and-opening-counts.md) Demand ahead and opening counts
- [0161](0161-pieces-as-units.md) Pieces as units
- [0162](0162-scanning-labels.md) Scanning labels
- [0163](0163-pieces-scanned-from-the-kit.md) Pieces scanned from the kit
- [0164](0164-the-kit-screen.md) The kit screen
- [0165](0165-suppliers.md) Suppliers
- [0166](0166-purchase-orders.md) Purchase orders
- [0167](0167-receipts-and-landed-cost.md) Receipts and landed cost
- [0169](0169-supplier-claims.md) Supplier claims
- [0170](0170-stock-photos.md) Photographs of stock
- [0172](0172-supplier-scorecard.md) Supplier scorecard
- [0173](0173-matching-a-client-to-stock.md) Matching a client to stock
- [0174](0174-custom-orders.md) Custom orders
- [0175](0175-custom-pieces-reserved.md) Custom pieces reserved
- [0177](0177-custom-orders-in-the-app.md) Custom orders in the app
- [0178](0178-stock-at-risk.md) Stock at risk
- [0179](0179-demand-forecast.md) Demand forecast
- [0180](0180-supply-plan.md) Supply plan
- [0181](0181-tomorrows-kits.md) Tomorrow's kits
- [0182](0182-the-events-calendar.md) The events calendar and the forecast on the Supply plan
- [0183](0183-forecast-accuracy.md) Forecast accuracy
- [0184](0184-the-one-visit-range.md) The one-visit range
- [0185](0185-cycle-counts.md) Cycle counts
- [0186](0186-usage-and-shrinkage.md) Usage against expected, and shrinkage
- [0187](0187-recalls.md) Recalls
- [0188](0188-failure-rates-and-value-at-risk.md) Failure rates and value at risk
- [0190](0190-foreign-orders-judged-at-a-rate.md) Foreign orders judged at a rate
- [0191](0191-a-replaced-piece-comes-off.md) A replaced piece comes off
- [0222](0222-consumables-short-of-expected.md) Consumables short of what a visit expects are said why, and checked
- [0239](0239-technician-light-look.md) The technician app's new look: white, navy and Plex, screen by screen
- [0240](0240-consultation-rules-and-inches.md) A consultation uses nothing from the kit, a first fit takes the profile, and the head is measured in inches
- [0241](0241-tab-shell-today-and-me.md) The technician app's tab bar, Today redrawn, and Me with sign out
- [0242](0242-client-record.md) A client's record for the technicians: alerts, the handoff note, and their history
- [0243](0243-job-and-the-door.md) The job and the door in the new look
- [0244](0244-the-visit-engine.md) The visit engine, its plan, and the photographs
- [0245](0245-the-steps.md) The visit's steps in the new look
- [0246](0246-closed-and-sent-back.md) Closed, and a step sent back
- [0247](0247-the-steps-left.md) The steps left from PR 7
- [0248](0248-safety.md) A technician's safety on a visit
- [0249](0249-schedule-kit-and-me.md) Schedule, Kit and Me
- [0250](0250-guides-and-alerts.md) Guides and alerts
- [0251](0251-hindi-and-the-sign-in.md) Hindi on every screen, and the sign-in redrawn
- [0254](0254-client-signs-off-the-fit.md) The client signs off the fit
- [0258](0258-the-technician-design-pass.md) The technician app's design pass
- [0267](0267-the-technician-design-check.md) The technician app's design check
- [0268](0268-the-visits-design-check.md) The visit's design check
- [0270](0270-the-design-checks-api-side.md) The design check's API side
- [0271](0271-the-technician-follow-ups.md) The technician follow-ups
- [0273](0273-why-a-hair-system-failed.md) Why a hair system failed
- [0280](0280-the-technician-apps-hindi-corrected.md) The technician app's Hindi corrected, and the job card's arrival named
- [0291](0291-pieces-without-labels.md) A piece without a label never stops the fit
- [0296](0296-no-empty-reference-photograph.md) A guided task draws no reference photograph until it has one
- [0298](0298-past-weeks-on-schedule.md) Schedule goes back to past weeks, and never past this one
- [0311](0311-dated-technician-grades.md) Dated technician grades
- [0339](0339-frappe-hr-sync.md) Frappe HR: people and leave kept in step with the console
- [0349](0349-stock-movements-from-a-file.md) Stock movements from a file
- [0372](0372-skus-and-supplier-gst.md) Consumables are bought and sent in SKUs, and supplier bills carry GST
- [0378](0378-tools-and-kits.md) Technicians' tools, their kits, and what they ask for
- [0384](0384-drives-on-past-days-and-the-console.md) The drive to a visit shows on past days, and on the console
- [0385](0385-the-questions-before-a-visit.md) The questions before a visit
- [0395](0395-the-questions-once-booked.md) The questions, once booked
- [0404](0404-two-profile-pages-and-a-silent-store.md) The hair profile in two pages, and a phone whose store stops answering
- [0451](0451-what-to-send-or-order.md) What to send or order for the visits booked

### Money and Books

- [0033](0033-credit-ledger.md) The credit ledger
- [0044](0044-payments-mirror.md) The payments mirror
- [0055](0055-invoices.md) The invoice for a finished job
- [0056](0056-issuing-the-invoice.md) The invoice is issued, and shown beside the visit
- [0073](0073-prices-from-the-price-book.md) Prices from the price book, on the site and in FSM's catalogue
- [0096](0096-a-no-shows-charge-and-its-dispute.md) A no-show's charge and its dispute, and the free change a visit ops moved keeps
- [0100](0100-a-refund-is-made-once.md) A refund is made once, however often it is asked for
- [0108](0108-discount-codes.md) Discount codes
- [0152](0152-standard-costs.md) Standard costs
- [0168](0168-bills-in-books.md) Bills in Books
- [0171](0171-vendor-credits.md) Vendor credits
- [0176](0176-custom-order-refunds.md) Custom order refunds
- [0192](0192-free-remakes.md) Free remakes
- [0202](0202-razorpay-events-queued.md) Razorpay's events are queued, and every queue has its dead letters
- [0209](0209-paid-at-the-visit-by-upi.md) Paid at the visit by UPI, while online payment is off
- [0257](0257-razorpay-only.md) Razorpay is the only way to pay
- [0261](0261-razorpay-money-in-books.md) Razorpay's money in Books, from payment to the bank
- [0274](0274-gst-on.md) GST on: prices with their GST, and every invoice line and fee carrying its tax
- [0279](0279-one-rule-for-paying-and-the-tagline-as-written.md) One rule for paying, and the tagline as written
- [0300](0300-payment-links-on-whatsapp.md) Payment links on WhatsApp, through our own address
- [0341](0341-payroll-through-frappe.md) Payroll through Frappe HR: visit pay, expenses, Books and payslips
- [0357](0357-whole-rupees-after-a-code.md) What the client pays after a code is a whole rupee
- [0358](0358-the-fit-is-paid-before-it-starts.md) The fit is paid before it starts
- [0361](0361-prices-after-the-consultation.md) Prices after the consultation, and a first fit in its parts
- [0393](0393-fit-revenue-and-total-revenue.md) Fit revenue and total revenue
- [0402](0402-the-fee-read-from-the-payouts-payments.md) Razorpay's fee, read from the payments in its payout
- [0415](0415-gst-by-what-is-sold.md) Each visit is taxed as what it sells
- [0418](0418-app-bookings-get-no-razorpay-texts.md) A visit booked in the app gets no text from Razorpay
- [0427](0427-free-and-hand-recorded-custom-orders.md) Free custom orders, and their payments and refunds recorded by hand
- [0428](0428-where-books-stands-and-why.md) Where Books stands, and why, on payments, receipts and claims
- [0432](0432-an-advance-on-the-fit.md) An advance on the fit
- [0482](0482-pay-goes-by-the-payslip.md) Pay goes by what the payslip says

### Privacy and accounts

- [0019](0019-erasure.md) Erasure
- [0029](0029-sessions.md) Sessions for the client app
- [0030](0030-one-time-codes.md) One-time codes for the client app's login
- [0042](0042-client-profile.md) The client's profile: address, consents, number change, deletion
- [0049](0049-dpdp.md) DPDP readiness
- [0066](0066-erasure-all-or-nothing.md) Erasure is all or nothing
- [0080](0080-consents-given-by-booking.md) The photograph consents, given by booking
- [0094](0094-where-a-consent-was-given.md) Where a consent was given, and an erasure blanks a check-in's coordinates
- [0219](0219-one-line-consents.md) One-line consents, with the full notice a link away
- [0416](0416-the-try-on-notice-tells-of-a-call.md) The try-on's notice tells of a call
- [0455](0455-the-photo-notice-says-what-they-are-for.md) The photo notice says what visit photos are for

### Messages and the CRM

- [0011](0011-lead-api.md) The lead API
- [0012](0012-zoho-sync.md) The Zoho sync
- [0016](0016-whatsapp-through-evolution.md) WhatsApp through Evolution API, for now
- [0020](0020-production-on-the-zoho-test-org.md) Production uses the Zoho test org, for now (superseded)
- [0041](0041-outbound-messages-for-phase-2.md) Outbound messages for Phase 2, and delivery receipts
- [0047](0047-visit-messages.md) Messages about a client's visits
- [0050](0050-crm-in-the-real-org.md) The CRM moves to the real Zoho org
- [0059](0059-a-clients-history.md) A client's history, and where a customer lives in the CRM
- [0060](0060-an-invited-friend-reaches-ops-and-the-crm.md) An invited friend reaches ops and the CRM
- [0070](0070-vendor-correctness.md) What we write to Zoho is right, written once, and asked for sparingly
- [0074](0074-hand-offs-and-messages.md) What each person learns when something changes for them
- [0114](0114-whatsapp-business-platform-through-msg91.md) The WhatsApp Business Platform through MSG91
- [0128](0128-messages-with-the-words-set.md) Messages in the words set
- [0129](0129-the-care-inbox.md) The Care inbox
- [0130](0130-replies-from-the-care-inbox.md) Replies from the Care inbox
- [0131](0131-care-people.md) Each client's Care person
- [0132](0132-the-reply-clock.md) The reply clock
- [0133](0133-the-after-hours-reply.md) The after-hours reply
- [0134](0134-care-cover.md) Days off and cover for the Care team
- [0135](0135-city-matters.md) City matters
- [0136](0136-care-names.md) The name a client knows their Care person by
- [0137](0137-last-contact-in-the-crm.md) A client's last contact in the CRM
- [0138](0138-strangers-in-the-inbox.md) Chats from numbers we don't know
- [0139](0139-care-shifts.md) Care on shift
- [0140](0140-the-client-panel.md) The client beside their chat
- [0141](0141-quick-replies.md) Quick replies
- [0142](0142-moving-every-client.md) Moving every client, and technicians in the inbox
- [0143](0143-remedies.md) Remedies
- [0144](0144-care-numbers.md) The Care numbers
- [0145](0145-technician-presets.md) A technician's word from the job card
- [0197](0197-one-inbound-port.md) One inbound port
- [0203](0203-a-vendor-down-is-held-off.md) A vendor that is down is held off, and a contact change waits in D1
- [0255](0255-client-alerts-and-push.md) Client alerts and push, and the live visit
- [0259](0259-the-issue-log.md) The issue log
- [0260](0260-ratings.md) Ratings
- [0276](0276-a-message-whatsapp-refuses.md) A message WhatsApp refuses
- [0315](0315-a-remedy-past-the-limit-given-by-one-who-may-approve-it.md) A remedy past the limit, given by one who may approve it
- [0322](0322-care-times.md) Customer Care's times, to the minute
- [0323](0323-the-unanswered-lead-alert.md) The unanswered-lead alert (superseded)
- [0359](0359-reminder-and-nudges.md) A reminder before a consultation, and the nudges
- [0375](0375-the-whatsapp-menu.md) The WhatsApp menu
- [0376](0376-booking-inside-whatsapp.md) Booking inside WhatsApp
- [0377](0377-messages-in-hindi.md) Messages in Hindi
- [0381](0381-a-photo-sent-in-the-chat.md) A photo sent in the chat
- [0383](0383-an-address-with-no-place-on-the-map.md) An address with no place on the map
- [0388](0388-every-message-in-the-chat.md) Every message in the chat, and an alert for each that waits
- [0396](0396-whoever-writes-is-a-lead.md) Whoever writes is a lead
- [0410](0410-photos-in-the-chat.md) Photos in the chat
- [0412](0412-message-alerts-beside-the-theme.md) Message alerts beside the theme
- [0414](0414-instagram-in-the-inbox.md) Instagram's messages are read and answered in Chats
- [0419](0419-a-number-not-checked.md) A number nobody checked, and the record a mistyped one made
- [0435](0435-whatsapp-templates-in-the-database.md) WhatsApp's templates are rows, with the code's texts as the way back
- [0436](0436-flows-as-data.md) The flows of messages are rows
- [0437](0437-locked-flows.md) What of a flow is locked
- [0439](0439-the-flow-engine.md) The engine that sends the timed flows
- [0440](0440-flows-move-by-events.md) Clients move through a flow as things change
- [0441](0441-calls-in-the-flows.md) Calls in the flows, and versions a release cannot run
- [0442](0442-new-wording-goes-to-whatsapp.md) A message's new words go to WhatsApp, and the old ones out until it passes them
- [0443](0443-messages-and-calls-ops-write.md) Ops write messages and calls of their own, and the server holds each to its consent
- [0444](0444-ops-change-the-flows.md) Ops change the flows
- [0445](0445-what-starts-a-flow.md) What starts a flow, and who it is for
- [0446](0446-who-may-be-called.md) Who our assistant may call
- [0448](0448-messages-and-calls-added-to-a-flow.md) Ops add a message or a call of their own to a flow
- [0449](0449-ops-make-flows.md) Ops make flows of their own
- [0453](0453-kinds-of-call.md) Ops set up the kinds of call, and approve each change
- [0454](0454-the-call-library.md) A private library that calls answer from
- [0457](0457-an-agent-for-each-kind-of-call.md) Each kind of call has an agent of its own, kept in step by our code
- [0461](0461-what-a-call-is-told.md) A call is told what its kind picks of its person, and nothing else
- [0465](0465-calls-reviewed.md) Every answered call is scored, reviewed by its team, and counted in its week
- [0466](0466-a-stop-said-on-a-call.md) A stop said on a call leaves a booked visit's messages
- [0467](0467-a-change-is-tried-first.md) A change to a kind of call is tried before calls go by it
- [0470](0470-calls-to-us.md) A call made to us is kept as those we place are
- [0471](0471-what-a-call-to-us-comes-to.md) What was asked for on a call to us is left to somebody who sees it
- [0472](0472-the-main-line-answered.md) The assistant answers a number ops set, and passes a caller to Care
- [0473](0473-free-times-on-a-call.md) A call can be offered the free times for a demo
- [0475](0475-a-demo-booked-on-a-call.md) A demo booked on a call
- [0476](0476-a-visit-moved-on-a-call.md) A visit moved on a call
- [0479](0479-told-of-their-own-visit.md) A client is told about their own visit unless they have said no
- [0480](0480-every-call-as-the-owners-agent.md) Every call speaks as the owner's own agent does
- [0481](0481-an-agent-books-and-moves.md) An agent books and moves a visit by tools of its own

### Referrals

- [0027](0027-referral-landing.md) The referral landing: a Worker beside the site's assets
- [0048](0048-referrals.md) Referrals and the waitlist
- [0083](0083-anyone-signed-in-can-refer.md) Anyone signed in can refer
- [0089](0089-an-invite-is-not-lost.md) An invite is not lost when the friend books away from its page
- [0107](0107-referral-rewards-in-the-console.md) What a referral earns, set in the console, each side apart
- [0123](0123-partner-referral-channels.md) Partner referral channels
- [0124](0124-partner-statements.md) Partners' monthly statements
- [0125](0125-partner-discount-codes.md) A partner's discount code
- [0218](0218-refer-opens-at-the-first-consultation.md) Refer opens at the first consultation

### The try-on

- [0013](0013-departures-from-the-ailabtools-harness.md) Departures from the AILabTools harness
- [0014](0014-try-on-api.md) The try-on API
- [0015](0015-render-pipeline.md) The render pipeline and its budget
- [0017](0017-no-paid-face-precheck.md) No paid face pre-check
- [0018](0018-one-look-pro-only-lead-notices.md) One look per visitor, Pro only, and new-lead notices
- [0024](0024-the-browsers-own-look.md) The browser's own look: an optional gate, and a look shown again
- [0082](0082-try-ons-in-the-app.md) A client's try-on in the app
- [0084](0084-a-clients-try-on-is-kept.md) A client's try-on is kept
- [0104](0104-the-try-ons-look-on-whatsapp-only.md) The try-on's look on WhatsApp only
- [0201](0201-the-try-on-on-youcam.md) The try-on on YouCam
- [0379](0379-the-try-on-inside-whatsapp.md) The try-on inside WhatsApp

### The site

- [0021](0021-public-site.md) The public site: Astro in site/, on staging first
- [0022](0022-site-departures-from-v2.md) Where the site departs from v2 or the front-end prompt
- [0103](0103-the-home-pages-first-copy-round.md) The home page's first copy round
- [0204](0204-the-sites-price-pipeline-removed.md) The site's price pipeline is removed
- [0206](0206-trusted-types-and-a-nonce-per-page.md) Trusted Types enforced, and a nonce on every page
- [0213](0213-the-sites-second-copy-round.md) The site's second copy round
- [0214](0214-from-the-site-into-the-app.md) From the site into the app, and the look on the page
- [0215](0215-the-range-as-a-table.md) The range as a table
- [0216](0216-the-sites-polish-pass.md) The site's polish pass
- [0217](0217-the-try-ons-photo-taken-and-looked-at.md) The try-on's photo, taken and looked at; no question of where the hair loss is
- [0262](0262-the-sites-typeface-and-palette.md) The site's typeface and palette
- [0263](0263-the-home-pages-order-and-bands.md) The home page's order and bands
- [0264](0264-the-hero-restyled.md) The hero, restyled
- [0265](0265-book-and-try-on-the-client-apps-look.md) `/book` and `/try` on the client app's look
- [0266](0266-the-sites-header-book-and-focus-ring.md) The site's header Book and focus ring
- [0269](0269-the-one-visits-note-on-book.md) The one visit's note on `/book`
- [0272](0272-the-one-visit-is-paid-through-razorpay-only.md) The one visit is paid through Razorpay only
- [0285](0285-every-site-booking-is-a-sign-in.md) Every booking on the site asks the WhatsApp code, and signs the client in
- [0321](0321-the-gurgaon-page.md) The Gurgaon page paid ads land on
- [0325](0325-search-pages-and-opening-hours.md) Search pages and the business's opening hours
- [0326](0326-one-page-per-city.md) One page per city, and one footer
- [0344](0344-call-beside-whatsapp-and-careers.md) Call beside WhatsApp, and Careers in the footer
- [0346](0346-the-sites-visit-lengths.md) The site's visit lengths are its own
- [0353](0353-the-gurgaon-heros-wide-cut.md) The Gurgaon hero's wide cut, and "See your new look"
- [0360](0360-the-gurgaon-hero-shows-transformations.md) The Gurgaon hero shows transformations
- [0364](0364-the-form-in-the-city-hero.md) The booking form in a city page's hero
- [0371](0371-the-try-on-opens-on-one-screen.md) The try-on opens on one screen
- [0373](0373-the-hair-system-pages.md) The hair systems' own pages
- [0380](0380-the-ranges-cards-and-links.md) The range's cards on the home page, and links to it
- [0386](0386-the-sites-header-menu-and-footer.md) The site's header, menu and footer
- [0387](0387-hair-patch.md) "Hair patch", everywhere a person reads it
- [0420](0420-the-demo-and-the-hair-patch.md) The demo, the hair patch's types, and a technician no message names

### The ops console

- [0031](0031-access-and-audit.md) Access on the ops surface, and the audit log
- [0061](0061-ops-editable-inputs.md) The business inputs ops change without a developer
- [0071](0071-what-ops-see-before-a-setting-changes.md) What ops see before a setting changes, and who the console says they are (superseded)
- [0072](0072-ops-clients-and-queues.md) The ops console's clients and queues
- [0078](0078-the-queues-no-board-draws.md) The console's queues that no board draws
- [0088](0088-every-policy-in-the-console.md) Every policy in the console
- [0092](0092-task-owners.md) Whose each task is, a visit ops close without a follow-up, and an address given to ops
- [0109](0109-console-departments-and-access.md) The console by departments, and who may do what in it
- [0120](0120-the-board-sees-the-road.md) The board sees the road
- [0126](0126-the-words-page.md) The Words page
- [0127](0127-publishing-the-words.md) Publishing the site's words
- [0147](0147-task-spans.md) Task spans
- [0150](0150-spend.md) Spend
- [0154](0154-targets-and-reporting-access.md) Targets and reporting access
- [0189](0189-the-staff-list-on-by-default.md) The Staff list on by default
- [0193](0193-the-rest-of-the-rules-in-the-console.md) The rest of the rules in the console
- [0208](0208-the-console-redesigned.md) The console redesigned: work first, Settings in one place, and two themes
- [0212](0212-editing-in-place.md) Editing in place
- [0220](0220-opening-a-city-from-india-posts-pincodes.md) Opening a city from India Post's pincodes
- [0221](0221-launches-scheduled-paused-and-checked.md) Launches scheduled, paused and checked first
- [0224](0224-demand-and-the-next-to-open.md) Demand, and the next pincodes to open
- [0225](0225-the-console-on-a-desk-and-a-phone.md) The console on a desk and a phone, to the November redesign
- [0226](0226-the-console-frame-redesigned.md) The console's frame, to the November redesign
- [0227](0227-today-by-home-and-tasks-as-one-table.md) Today by home, and Tasks as one table
- [0228](0228-the-header-city-within-a-persons-reach.md) The header's city, within a person's reach
- [0229](0229-dispatch-and-booking-redesigned.md) Dispatch and booking, to the November redesign
- [0230](0230-clients-redesigned.md) Clients and a client's page, to the November redesign
- [0231](0231-messages-redesigned.md) Messages, to the November redesign
- [0232](0232-technicians-stock-and-money-redesigned.md) A technician's page, Stock and Money, to the November redesign
- [0233](0233-settings-redesigned.md) Settings, to the November redesign
- [0234](0234-every-settings-page-aligned.md) Every Settings page in the redesign's look
- [0235](0235-full-size-check-fixes.md) The redesign checked at full size, and what it changed
- [0236](0236-second-design-pass.md) The second design pass: heads, folded lists, items, and each thing where it is used
- [0237](0237-every-list-sorts.md) Every list sorts, a long one narrows, and its heads stand over their figures
- [0238](0238-third-design-pass.md) Third design pass: one home, the chat's column, a record's facts beside its head, Inventory's one row of tabs
- [0282](0282-tasks-chosen-together.md) Tasks chosen together, and the keys a desk moves by
- [0283](0283-changed-and-deleted-while-unused.md) What ops configure is changed, and deleted while nothing uses it
- [0301](0301-the-console-look-to-the-22-november-redesign.md) The console's look, to the 22 November redesign
- [0302](0302-tasks-written-by-hand.md) Tasks written by hand
- [0303](0303-snoozing-a-task.md) Snoozing a task
- [0304](0304-the-work-screens-to-the-22-november-redesign.md) The Work screens, to the 22 November redesign
- [0305](0305-a-technicians-start-date.md) A technician's start date
- [0306](0306-the-people-screens-to-the-22-november-redesign.md) The People screens, to the 22 November redesign
- [0307](0307-the-people-rulings.md) The People rulings
- [0308](0308-the-inventory-screens-to-the-22-november-redesign.md) The Inventory screens, to the 22 November redesign
- [0309](0309-the-requests-and-money-screens-to-the-22-november-redesign.md) The Requests and Money screens, to the 22 November redesign
- [0310](0310-the-growth-and-reports-screens-to-the-22-november-redesign.md) The Growth and Reports screens, to the 22 November redesign
- [0313](0313-the-settings-screens-to-the-22-november-redesign.md) The Settings screens, to the 22 November redesign
- [0314](0314-change-everywhere-and-forms-in-a-grid.md) Change everywhere, and forms in a grid
- [0316](0316-every-console-action-an-icon.md) Every console action an icon (superseded)
- [0317](0317-targets-progress.md) Targets progress
- [0318](0318-care-team-beside-messages.md) Care team beside Messages
- [0319](0319-rules-that-hold-together.md) Rules that hold together
- [0320](0320-lead-stages.md) A lead's stages, and a lead lost
- [0327](0327-a-city-switched-off.md) A city switched off
- [0328](0328-a-notice-in-its-own-wash.md) A notice in its own wash, one empty state, and every option in view
- [0329](0329-filters-on-pills-and-dates-one-way.md) Filters on pills, a period on one pill, and dates written one way
- [0330](0330-technicians-and-their-pay-as-drawn.md) Technicians and their pay, as the redesign draws them
- [0331](0331-a-clients-pages-as-drawn.md) A client's pages, as the redesign draws them
- [0332](0332-the-rest-as-drawn.md) The rest of the screens, as the redesign draws them
- [0333](0333-the-last-screens-as-drawn.md) The last of the screens, as the redesign draws them
- [0334](0334-the-areas.md) The areas: each route, rule, task and alert in one, before roles decide
- [0335](0335-roles.md) Roles: the built-in ones, the business's own, and who holds which
- [0336](0336-the-roles-screens.md) The roles screens: Roles, a person's roles on Staff, and what they'll see
- [0337](0337-the-switch.md) The switch: roles decide, with a week to switch back
- [0338](0338-every-use.md) Discount codes: every use
- [0340](0340-grants-dropped.md) Grants dropped: roles decide alone
- [0342](0342-grants-dropped-before-launch.md) Grants dropped before launch
- [0343](0343-each-route-names-its-area.md) Each route names its area alone
- [0347](0347-a-pincodes-neighbourhoods.md) A pincode's neighbourhoods
- [0350](0350-the-consoles-speed.md) The console's speed
- [0368](0368-console-columns-by-what-they-hold.md) The console's table columns, as wide as what they hold
- [0374](0374-the-consoles-phone-screens.md) The console's phone screens
- [0392](0392-rows-deleted-together-totals-and-periods.md) Rows deleted together, a total row, and a period on every dated list
- [0394](0394-activity-by-person-area-and-action.md) Activity by person, area and action
- [0397](0397-merging-two-clients.md) Merging two records of one client, and editing a name
- [0401](0401-what-was-fitted-is-asked.md) What was fitted is asked when a visit is closed by hand
- [0405](0405-a-write-holds-its-drawer.md) A write is sent once, and its drawer waits for the answer
- [0407](0407-the-patch-they-wear.md) The patch they wear that isn't ours
- [0408](0408-hair-details-missing.md) Hair details missing before a fit
- [0411](0411-snoozed-tasks-in-view.md) Snoozed tasks in view
- [0413](0413-leads-for-growth.md) Leads are Growth's until their first fit
- [0422](0422-one-profile-one-timeline.md) One profile a person, and their Timeline first
- [0424](0424-a-city-with-no-pincode.md) A person's city, and a place on the waitlist with no pincode
- [0426](0426-the-marketing-page.md) The Marketing page, and the site's visits from GA4
- [0433](0433-a-call-for-whoever-wrote-first.md) Whoever wrote to us first is called, until they write back
- [0434](0434-task-exits.md) Each task that leaves the board is recorded, with how and who
- [0438](0438-the-buying-screens-by-what-waits.md) Purchasing, Supply plan, Quality, Usage, Kit templates and Suppliers open on what waits
- [0450](0450-one-design-standard.md) One design standard
- [0460](0460-the-main-act-in-words.md) The main act in words, the rest one icon a verb
- [0477](0477-a-value-changes-in-a-step-with-undo.md) A value changes in a step, with Undo
- [0478](0478-what-is-taken-off-is-put-back.md) What is taken off is put back by Undo

## Every decision, oldest first

| ADR | Decision | Date | Status | Changed by |
| --- | --- | --- | --- | --- |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | 2026-09-21 | accepted |  |
| [0002](0002-repository-layout-and-tooling.md) | Repository layout and tooling | 2026-09-21 | accepted |  |
| [0003](0003-environment-identity-guard.md) | Environment identity guard | 2026-09-21 | accepted |  |
| [0004](0004-routing-and-hostnames.md) | Routing and hostnames | 2026-09-21 | accepted |  |
| [0005](0005-environment-isolation-in-wrangler-config.md) | Environment isolation in the wrangler config | 2026-09-21 | accepted | [0375](0375-the-whatsapp-menu.md) |
| [0006](0006-deployment-pipeline.md) | Deployment pipeline | 2026-09-21 | superseded by 0205 on 15 October 2026, which says how the pipeline runs now | [0010](0010-applying-triggers.md), [0075](0075-tests-held-to-the-contract-and-the-local-stack.md), [0205](0205-the-pipeline-as-it-runs.md) |
| [0007](0007-platform-constraints.md) | Platform facts that block M1's definition of done | 2026-09-21 | resolved by 0008 | [0008](0008-owner-decisions-on-platform-constraints.md) |
| [0008](0008-owner-decisions-on-platform-constraints.md) | Owner decisions on the platform constraints | 2026-09-21 | accepted |  |
| [0009](0009-stay-inside-cloudflare-free-tier.md) | Stay inside Cloudflare's free tier | 2026-09-21 | accepted | [0112](0112-workers-paid.md), [0194](0194-the-build-on-workers-paid.md) |
| [0010](0010-applying-triggers.md) | Applying triggers | 2026-09-21 | accepted |  |
| [0011](0011-lead-api.md) | The lead API | 2026-09-21 | accepted | [0067](0067-alerts-and-silent-failures.md) |
| [0012](0012-zoho-sync.md) | The Zoho sync | 2026-09-21 | accepted | [0070](0070-vendor-correctness.md), [0203](0203-a-vendor-down-is-held-off.md) |
| [0013](0013-departures-from-the-ailabtools-harness.md) | Departures from the AILabTools harness | 2026-09-21 | accepted |  |
| [0014](0014-try-on-api.md) | The try-on API | 2026-09-21 | accepted | [0018](0018-one-look-pro-only-lead-notices.md), [0039](0039-phase-2-budget.md), [0084](0084-a-clients-try-on-is-kept.md), [0104](0104-the-try-ons-look-on-whatsapp-only.md), [0201](0201-the-try-on-on-youcam.md) |
| [0015](0015-render-pipeline.md) | The render pipeline and its budget | 2026-09-21 | accepted | [0070](0070-vendor-correctness.md), [0201](0201-the-try-on-on-youcam.md) |
| [0016](0016-whatsapp-through-evolution.md) | WhatsApp through Evolution API, for now | 2026-09-21 | accepted | [0114](0114-whatsapp-business-platform-through-msg91.md) |
| [0017](0017-no-paid-face-precheck.md) | No paid face pre-check | 2026-09-21 | accepted |  |
| [0018](0018-one-look-pro-only-lead-notices.md) | One look per visitor, Pro only, and new-lead notices | 2026-09-21 | accepted | [0104](0104-the-try-ons-look-on-whatsapp-only.md), [0201](0201-the-try-on-on-youcam.md) |
| [0019](0019-erasure.md) | Erasure | 2026-09-21 | accepted | [0066](0066-erasure-all-or-nothing.md), [0094](0094-where-a-consent-was-given.md) |
| [0020](0020-production-on-the-zoho-test-org.md) | Production uses the Zoho test org, for now | 2026-09-21 | superseded by 0050 on 22 September 2026 | [0050](0050-crm-in-the-real-org.md) |
| [0021](0021-public-site.md) | The public site: Astro in site/, on staging first | 2026-09-22 | accepted |  |
| [0022](0022-site-departures-from-v2.md) | Where the site departs from v2 or the front-end prompt | 2026-09-22 | accepted | [0073](0073-prices-from-the-price-book.md), [0103](0103-the-home-pages-first-copy-round.md), [0104](0104-the-try-ons-look-on-whatsapp-only.md), [0409](0409-the-new-logo.md) |
| [0023](0023-launch-hardening.md) | Launch hardening: headers, analytics, budgets | 2026-09-22 | accepted | [0206](0206-trusted-types-and-a-nonce-per-page.md), [0281](0281-the-consoles-first-load-counts-today.md), [0284](0284-the-first-screen-and-the-precache.md), [0286](0286-the-icons-are-the-mark.md) |
| [0024](0024-the-browsers-own-look.md) | The browser's own look: an optional gate, and a look shown again | 2026-09-22 | accepted, on the owner's review of 22 September 2026 | [0104](0104-the-try-ons-look-on-whatsapp-only.md) |
| [0025](0025-phase-2-conflicts-register.md) | Phase 2: the conflicts register | 2026-09-22 | accepted, and kept up to date | [0200](0200-staging-tenants-of-its-own.md), [0333](0333-the-last-screens-as-drawn.md), [0479](0479-told-of-their-own-visit.md) |
| [0026](0026-hosts-and-surfaces.md) | Hosts and surfaces | 2026-09-22 | accepted |  |
| [0027](0027-referral-landing.md) | The referral landing: a Worker beside the site's assets | 2026-09-22 | accepted | [0073](0073-prices-from-the-price-book.md) |
| [0028](0028-photographs-from-the-app.md) | Photographs from the technician app | 2026-09-23 | accepted | [0093](0093-the-storage-meter.md), [0246](0246-closed-and-sent-back.md) |
| [0029](0029-sessions.md) | Sessions for the client app | 2026-09-22 | accepted |  |
| [0030](0030-one-time-codes.md) | One-time codes for the client app's login | 2026-09-22 | accepted | [0070](0070-vendor-correctness.md), [0097](0097-staging-logins-open-reminders-fenced.md) |
| [0031](0031-access-and-audit.md) | Access on the ops surface, and the audit log | 2026-09-22 | accepted | [0072](0072-ops-clients-and-queues.md), [0350](0350-the-consoles-speed.md), [0394](0394-activity-by-person-area-and-action.md) |
| [0032](0032-fsm-mirror.md) | The FSM mirror, and Books documents | 2026-09-22 | superseded by 0110 on 4 October 2026: FSM's mirror is gone with FSM | [0070](0070-vendor-correctness.md), [0075](0075-tests-held-to-the-contract-and-the-local-stack.md), [0101](0101-phase-1s-path-into-fsm-removed.md), [0110](0110-field-work-without-fsm.md) |
| [0033](0033-credit-ledger.md) | The credit ledger | 2026-09-22 | accepted | [0068](0068-a-paid-hold-is-kept.md), [0107](0107-referral-rewards-in-the-console.md) |
| [0034](0034-clash-check.md) | The clash check | 2026-09-22 | accepted | [0069](0069-dispatch-under-concurrency.md), [0117](0117-a-technician-takes-visits-in-their-own-city.md), [0210](0210-booking-by-start-time.md) |
| [0035](0035-window-slot-map.md) | The window-to-slot map | 2026-09-22 | accepted, with placeholder times | [0102](0102-window-times.md), [0210](0210-booking-by-start-time.md) |
| [0036](0036-geocoding.md) | Geocoding, for the check-in's geofence | 2026-09-23 | accepted | [0054](0054-address-capture.md) |
| [0037](0037-shared-packages.md) | Shared packages: the brand first | 2026-09-22 | accepted | [0076](0076-one-ui-layer-and-one-api-client.md), [0077](0077-a-token-scale-written-once.md) |
| [0038](0038-offline-writes.md) | The technician app's offline writes, and what they write to FSM | 2026-09-23 | accepted |  |
| [0039](0039-phase-2-budget.md) | The Phase 2 budget on the free plan | 2026-09-22 | accepted | [0073](0073-prices-from-the-price-book.md), [0084](0084-a-clients-try-on-is-kept.md), [0093](0093-the-storage-meter.md) |
| [0040](0040-phase-1-alignment.md) | Phase 1 aligned with Phase 2: the evening window, and "consultation" | 2026-09-22 | accepted |  |
| [0041](0041-outbound-messages-for-phase-2.md) | Outbound messages for Phase 2, and delivery receipts | 2026-09-22 | accepted |  |
| [0042](0042-client-profile.md) | The client's profile: address, consents, number change, deletion | 2026-09-22 | accepted | [0080](0080-consents-given-by-booking.md) |
| [0043](0043-client-app.md) | The client app: build, Worker and policy | 2026-09-22 | accepted | [0275](0275-the-apps-phase-2-pairs-retired.md), [0286](0286-the-icons-are-the-mark.md) |
| [0044](0044-payments-mirror.md) | The payments mirror | 2026-09-22 | accepted | [0067](0067-alerts-and-silent-failures.md), [0068](0068-a-paid-hold-is-kept.md), [0202](0202-razorpay-events-queued.md) |
| [0045](0045-self-serve-booking.md) | Self-serve booking and prepayment | 2026-09-22 | accepted | [0068](0068-a-paid-hold-is-kept.md), [0079](0079-an-address-before-a-slot.md), [0086](0086-the-next-visit-is-offered.md), [0100](0100-a-refund-is-made-once.md), [0209](0209-paid-at-the-visit-by-upi.md) |
| [0046](0046-moving-and-cancelling.md) | Moving and cancelling a visit | 2026-09-22 | accepted | [0068](0068-a-paid-hold-is-kept.md), [0096](0096-a-no-shows-charge-and-its-dispute.md) |
| [0047](0047-visit-messages.md) | Messages about a client's visits | 2026-09-22 | accepted | [0074](0074-hand-offs-and-messages.md), [0115](0115-a-move-to-another-day-waits-for-the-client.md), [0439](0439-the-flow-engine.md) |
| [0048](0048-referrals.md) | Referrals and the waitlist | 2026-09-22 | accepted | [0060](0060-an-invited-friend-reaches-ops-and-the-crm.md), [0071](0071-what-ops-see-before-a-setting-changes.md), [0074](0074-hand-offs-and-messages.md), [0080](0080-consents-given-by-booking.md), [0089](0089-an-invite-is-not-lost.md), [0107](0107-referral-rewards-in-the-console.md), [0218](0218-refer-opens-at-the-first-consultation.md), [0424](0424-a-city-with-no-pincode.md), [0479](0479-told-of-their-own-visit.md) |
| [0049](0049-dpdp.md) | DPDP readiness | 2026-09-22 | accepted | [0066](0066-erasure-all-or-nothing.md), [0074](0074-hand-offs-and-messages.md), [0094](0094-where-a-consent-was-given.md), [0219](0219-one-line-consents.md) |
| [0050](0050-crm-in-the-real-org.md) | The CRM moves to the real Zoho org | 2026-09-22 | accepted | [0059](0059-a-clients-history.md), [0070](0070-vendor-correctness.md) |
| [0051](0051-booking-from-the-site.md) | Booking from the site is the landing's booking | 2026-09-23 | accepted | [0060](0060-an-invited-friend-reaches-ops-and-the-crm.md), [0081](0081-the-site-takes-the-address.md), [0086](0086-the-next-visit-is-offered.md), [0089](0089-an-invite-is-not-lost.md), [0116](0116-book-asks-for-the-name-and-number-first.md) |
| [0052](0052-technician-sessions.md) | Technician sessions, devices and the day-before unlock | 2026-09-23 | accepted |  |
| [0053](0053-the-technician-app-offline.md) | The technician app offline: the outbox, the device and the camera | 2026-09-23 | accepted | [0251](0251-hindi-and-the-sign-in.md), [0270](0270-the-design-checks-api-side.md), [0271](0271-the-technician-follow-ups.md), [0469](0469-a-second-tap-is-the-firsts.md) |
| [0054](0054-address-capture.md) | Capturing an address: the fields, the pin, and the way to the door | 2026-09-23 | accepted | [0070](0070-vendor-correctness.md), [0098](0098-the-door-in-fsms-address.md) |
| [0055](0055-invoices.md) | The invoice for a finished job | 2026-09-23 | accepted | [0056](0056-issuing-the-invoice.md) |
| [0056](0056-issuing-the-invoice.md) | The invoice is issued, and shown beside the visit | 2026-09-23 | accepted | [0070](0070-vendor-correctness.md) |
| [0057](0057-one-payment-per-tap.md) | One payment per tap | 2026-09-23 | accepted |  |
| [0058](0058-one-tap-per-intent.md) | One tap per intent | 2026-09-24 | accepted |  |
| [0059](0059-a-clients-history.md) | A client's history, and where a customer lives in the CRM | 2026-09-24 | accepted for the derivation, the ops console and the client app |  |
| [0060](0060-an-invited-friend-reaches-ops-and-the-crm.md) | An invited friend reaches ops and the CRM | 2026-09-24 | accepted |  |
| [0061](0061-ops-editable-inputs.md) | The business inputs ops change without a developer | 2026-09-24 | accepted | [0071](0071-what-ops-see-before-a-setting-changes.md), [0072](0072-ops-clients-and-queues.md), [0085](0085-services-ops-can-edit.md), [0086](0086-the-next-visit-is-offered.md), [0087](0087-consumables-and-stock.md), [0088](0088-every-policy-in-the-console.md), [0220](0220-opening-a-city-from-india-posts-pincodes.md) |
| [0062](0062-leave-on-the-dispatch-board.md) | Leave on the dispatch board | 2026-09-24 | accepted | [0074](0074-hand-offs-and-messages.md), [0210](0210-booking-by-start-time.md) |
| [0063](0063-the-asked-window.md) | The asked window and the offered one | 2026-09-24 | accepted | [0069](0069-dispatch-under-concurrency.md), [0070](0070-vendor-correctness.md), [0074](0074-hand-offs-and-messages.md), [0101](0101-phase-1s-path-into-fsm-removed.md) |
| [0064](0064-converting-a-request.md) | Converting a Request by API | 2026-09-24 | superseded by 0110 on 4 October 2026: no booking becomes an FSM work order | [0101](0101-phase-1s-path-into-fsm-removed.md), [0110](0110-field-work-without-fsm.md) |
| [0065](0065-a-technicians-writes-reach-fsm.md) | A technician's writes reach FSM, in order, on a clock we can hold him to | 2026-09-25 | accepted | [0087](0087-consumables-and-stock.md) |
| [0066](0066-erasure-all-or-nothing.md) | Erasure is all or nothing | 2026-09-25 | accepted | [0094](0094-where-a-consent-was-given.md) |
| [0067](0067-alerts-and-silent-failures.md) | A failure that needs a person reaches one, once, with the IDs to act on | 2026-09-25 | accepted | [0195](0195-the-cron-a-job-at-a-time.md), [0277](0277-alerts-that-come-sooner.md) |
| [0068](0068-a-paid-hold-is-kept.md) | A paid hold is kept | 2026-09-25 | accepted | [0095](0095-a-booking-fsm-refuses-is-held.md), [0285](0285-every-site-booking-is-a-sign-in.md) |
| [0069](0069-dispatch-under-concurrency.md) | Dispatch under concurrency | 2026-09-25 | accepted |  |
| [0070](0070-vendor-correctness.md) | What we write to Zoho is right, written once, and asked for sparingly | 2026-09-25 | accepted | [0104](0104-the-try-ons-look-on-whatsapp-only.md) |
| [0071](0071-what-ops-see-before-a-setting-changes.md) | What ops see before a setting changes, and who the console says they are | 2026-09-26 | superseded in part by 0212 on 18 October 2026: a setting or a record now changes where it reads | [0086](0086-the-next-visit-is-offered.md), [0212](0212-editing-in-place.md), [0221](0221-launches-scheduled-paused-and-checked.md), [0450](0450-one-design-standard.md) |
| [0072](0072-ops-clients-and-queues.md) | The ops console's clients and queues | 2026-09-26 | accepted | [0092](0092-task-owners.md), [0333](0333-the-last-screens-as-drawn.md) |
| [0073](0073-prices-from-the-price-book.md) | Prices from the price book, on the site and in FSM's catalogue | 2026-09-26 | accepted | [0085](0085-services-ops-can-edit.md), [0087](0087-consumables-and-stock.md), [0103](0103-the-home-pages-first-copy-round.md), [0204](0204-the-sites-price-pipeline-removed.md), [0274](0274-gst-on.md) |
| [0074](0074-hand-offs-and-messages.md) | What each person learns when something changes for them | 2026-09-26 | accepted | [0092](0092-task-owners.md), [0096](0096-a-no-shows-charge-and-its-dispute.md), [0099](0099-the-clients-note-in-fsm.md) |
| [0075](0075-tests-held-to-the-contract-and-the-local-stack.md) | Tests held to the API's contract, and the whole system on a laptop | 2026-09-27 | accepted |  |
| [0076](0076-one-ui-layer-and-one-api-client.md) | One component layer and one API client for the front ends | 2026-09-27 | accepted | [0121](0121-the-site-and-the-app-book-with-the-same-parts.md), [0460](0460-the-main-act-in-words.md) |
| [0077](0077-a-token-scale-written-once.md) | A token scale written once, and names for what a value is for | 2026-09-27 | accepted | [0262](0262-the-sites-typeface-and-palette.md), [0450](0450-one-design-standard.md) |
| [0078](0078-the-queues-no-board-draws.md) | The console's queues that no board draws | 2026-09-27 | accepted |  |
| [0079](0079-an-address-before-a-slot.md) | An address before any slot | 2026-09-27 | accepted |  |
| [0080](0080-consents-given-by-booking.md) | The photograph consents, given by booking | 2026-09-27 | accepted, for counsel to confirm before production | [0094](0094-where-a-consent-was-given.md) |
| [0081](0081-the-site-takes-the-address.md) | The site takes the address before it books | 2026-09-27 | accepted | [0098](0098-the-door-in-fsms-address.md), [0285](0285-every-site-booking-is-a-sign-in.md) |
| [0082](0082-try-ons-in-the-app.md) | A client's try-on in the app | 2026-09-27 | accepted, on the owner's ruling of 27 September 2026 | [0084](0084-a-clients-try-on-is-kept.md) |
| [0083](0083-anyone-signed-in-can-refer.md) | Anyone signed in can refer | 2026-09-27 | withdrawn by the owner on 27 September 2026, the day it was made |  |
| [0084](0084-a-clients-try-on-is-kept.md) | A client's try-on is kept | 2026-09-27 | accepted, on the owner's ruling of 27 September 2026 | [0093](0093-the-storage-meter.md), [0104](0104-the-try-ons-look-on-whatsapp-only.md) |
| [0085](0085-services-ops-can-edit.md) | Services ops can edit | 2026-09-27 | accepted, on the owner's rulings of 27 September 2026 | [0211](0211-packages.md), [0406](0406-service-your-own-patch.md) |
| [0086](0086-the-next-visit-is-offered.md) | The next visit is offered, and the client books it | 2026-09-27 | accepted | [0085](0085-services-ops-can-edit.md), [0105](0105-a-consultation-and-fit-in-one-visit.md), [0211](0211-packages.md), [0253](0253-replacement-when-due-and-change-of-hair-system.md), [0430](0430-book-from-today.md) |
| [0087](0087-consumables-and-stock.md) | Consumables and their stock, and the job sheet, set in the console | 2026-09-27 | accepted, on the owner's rulings of 27 September 2026 | [0085](0085-services-ops-can-edit.md), [0222](0222-consumables-short-of-expected.md), [0372](0372-skus-and-supplier-gst.md), [0378](0378-tools-and-kits.md) |
| [0088](0088-every-policy-in-the-console.md) | Every policy in the console | 2026-09-28 | accepted, on the owner's standing rule of 27 September 2026 | [0095](0095-a-booking-fsm-refuses-is-held.md), [0096](0096-a-no-shows-charge-and-its-dispute.md), [0119](0119-blackouts-by-city-and-trained-fitters.md) |
| [0089](0089-an-invite-is-not-lost.md) | An invite is not lost when the friend books away from its page | 2026-09-28 | accepted |  |
| [0092](0092-task-owners.md) | Whose each task is, a visit ops close without a follow-up, and an address given to ops | 2026-09-28 | accepted | [0282](0282-tasks-chosen-together.md) |
| [0093](0093-the-storage-meter.md) | The storage meter, the photograph upload limit, and thumbnails made on the phone | 2026-09-28 | accepted, on the owner's rulings of 27 September 2026 | [0194](0194-the-build-on-workers-paid.md) |
| [0094](0094-where-a-consent-was-given.md) | Where a consent was given, and an erasure blanks a check-in's coordinates | 2026-09-28 | accepted, on the owner's rulings of 27 September 2026 | [0376](0376-booking-inside-whatsapp.md), [0379](0379-the-try-on-inside-whatsapp.md), [0479](0479-told-of-their-own-visit.md) |
| [0095](0095-a-booking-fsm-refuses-is-held.md) | A booking FSM refuses is held, not refunded | 2026-09-29 | superseded by 0110 on 4 October 2026: no booking waits on FSM, so none is held for ops | [0100](0100-a-refund-is-made-once.md), [0110](0110-field-work-without-fsm.md) |
| [0096](0096-a-no-shows-charge-and-its-dispute.md) | A no-show's charge and its dispute, and the free change a visit ops moved keeps | 2026-09-29 | accepted, on the owner's rulings of 27 September 2026 | [0100](0100-a-refund-is-made-once.md) |
| [0097](0097-staging-logins-open-reminders-fenced.md) | Staging logins open, reminders fenced | 2026-09-30 | accepted |  |
| [0098](0098-the-door-in-fsms-address.md) | The door in FSM's service address | 2026-10-01 | superseded by 0110 on 4 October 2026: the door is kept on our own address record | [0110](0110-field-work-without-fsm.md) |
| [0099](0099-the-clients-note-in-fsm.md) | The client's note in FSM | 2026-10-01 | superseded by 0110 on 4 October 2026: the client's note is kept on the visit in our own database | [0110](0110-field-work-without-fsm.md) |
| [0100](0100-a-refund-is-made-once.md) | A refund is made once, however often it is asked for | 2026-10-01 | accepted |  |
| [0101](0101-phase-1s-path-into-fsm-removed.md) | Phase 1's path into FSM is removed, and no booking carries a Request | 2026-10-01 | superseded by 0110 on 4 October 2026: with FSM gone there is no path into it to remove | [0110](0110-field-work-without-fsm.md) |
| [0102](0102-window-times.md) | The window times in the console | 2026-10-01 | accepted, on the owner's rulings of 30 September and 1 October 2026 | [0210](0210-booking-by-start-time.md), [0346](0346-the-sites-visit-lengths.md) |
| [0103](0103-the-home-pages-first-copy-round.md) | The home page's first copy round | 2026-10-01 | accepted | [0213](0213-the-sites-second-copy-round.md), [0215](0215-the-range-as-a-table.md), [0387](0387-hair-patch.md) |
| [0104](0104-the-try-ons-look-on-whatsapp-only.md) | The try-on's look on WhatsApp only | 2026-10-01 | accepted, on the owner's ruling D3 of 1 October 2026 | [0214](0214-from-the-site-into-the-app.md), [0217](0217-the-try-ons-photo-taken-and-looked-at.md), [0219](0219-one-line-consents.md), [0276](0276-a-message-whatsapp-refuses.md), [0379](0379-the-try-on-inside-whatsapp.md) |
| [0105](0105-a-consultation-and-fit-in-one-visit.md) | A consultation and fit in one visit | 2026-10-01 | accepted, on the owner's ruling D2 of 1 October 2026 and the rulings of the same day on the piece, the payment and the length | [0299](0299-fit-today.md), [0358](0358-the-fit-is-paid-before-it-starts.md), [0401](0401-what-was-fitted-is-asked.md), [0406](0406-service-your-own-patch.md) |
| [0106](0106-a-clients-hair-profile.md) | A client's hair profile: the fit spec and their history | 2026-10-01 | accepted, on the owner's rulings of 1 October 2026 | [0240](0240-consultation-rules-and-inches.md), [0270](0270-the-design-checks-api-side.md), [0385](0385-the-questions-before-a-visit.md), [0404](0404-two-profile-pages-and-a-silent-store.md) |
| [0107](0107-referral-rewards-in-the-console.md) | What a referral earns, set in the console, each side apart | 2026-10-01 | accepted, on the owner's ruling of 1 October 2026 |  |
| [0108](0108-discount-codes.md) | Discount codes | 2026-10-01 | accepted, on the owner's rulings of 1 October 2026 | [0283](0283-changed-and-deleted-while-unused.md), [0357](0357-whole-rupees-after-a-code.md) |
| [0109](0109-console-departments-and-access.md) | The console by departments, and who may do what in it | 2026-10-02 | accepted, on the owner's ruling of 2 October 2026 | [0198](0198-cities-as-data.md), [0208](0208-the-console-redesigned.md), [0283](0283-changed-and-deleted-while-unused.md) |
| [0110](0110-field-work-without-fsm.md) | Field work without Zoho FSM | 2026-10-02 | accepted, on the owner's ruling of 2 October 2026 |  |
| [0111](0111-a-technician-never-takes-two-visits-in-a-row.md) | A technician never takes two visits in a row | 2026-10-05 | accepted, on the owner's ruling of 5 October 2026 | [0118](0118-booking-never-dead-ends.md) |
| [0112](0112-workers-paid.md) | Workers Paid | 2026-10-06 | accepted, on the owner's purchase of 6 October 2026 |  |
| [0113](0113-fsms-columns-go.md) | FSM's columns go | 2026-10-06 | accepted | [0199](0199-derived-state-in-the-domain.md) |
| [0114](0114-whatsapp-business-platform-through-msg91.md) | The WhatsApp Business Platform through MSG91 | 2026-10-11 | accepted | [0197](0197-one-inbound-port.md), [0377](0377-messages-in-hindi.md), [0435](0435-whatsapp-templates-in-the-database.md) |
| [0115](0115-a-move-to-another-day-waits-for-the-client.md) | A move to another day waits for the client | 2026-10-11 | accepted |  |
| [0116](0116-book-asks-for-the-name-and-number-first.md) | /book asks for the name and number first | 2026-10-11 | accepted | [0214](0214-from-the-site-into-the-app.md), [0363](0363-the-number-proved-and-the-area-first.md) |
| [0117](0117-a-technician-takes-visits-in-their-own-city.md) | A technician takes visits in their own city | 2026-10-11 | accepted | [0118](0118-booking-never-dead-ends.md), [0223](0223-reach-from-home.md) |
| [0118](0118-booking-never-dead-ends.md) | Booking never dead-ends | 2026-10-11 | accepted |  |
| [0119](0119-blackouts-by-city-and-trained-fitters.md) | Blackouts by city, and trained fitters | 2026-10-11 | accepted | [0278](0278-a-technician-in-training-takes-no-visits.md) |
| [0120](0120-the-board-sees-the-road.md) | The board sees the road | 2026-10-11 | accepted |  |
| [0121](0121-the-site-and-the-app-book-with-the-same-parts.md) | The site and the app book with the same parts | 2026-10-11 | accepted | [0370](0370-the-site-books-only-a-start-time.md) |
| [0122](0122-technician-pay-per-visit.md) | Technician pay per visit | 2026-10-11 | accepted | [0311](0311-dated-technician-grades.md) |
| [0123](0123-partner-referral-channels.md) | Partner referral channels | 2026-10-11 | accepted |  |
| [0124](0124-partner-statements.md) | Partners' monthly statements | 2026-10-11 | accepted |  |
| [0125](0125-partner-discount-codes.md) | A partner's discount code | 2026-10-11 | accepted |  |
| [0126](0126-the-words-page.md) | The Words page | 2026-10-11 | accepted | [0442](0442-new-wording-goes-to-whatsapp.md) |
| [0127](0127-publishing-the-words.md) | Publishing the site's words | 2026-10-11 | accepted |  |
| [0128](0128-messages-with-the-words-set.md) | Messages in the words set | 2026-10-11 | accepted | [0435](0435-whatsapp-templates-in-the-database.md), [0442](0442-new-wording-goes-to-whatsapp.md) |
| [0129](0129-the-care-inbox.md) | The Care inbox | 2026-10-12 | accepted | [0207](0207-closed-chats-archived.md), [0381](0381-a-photo-sent-in-the-chat.md), [0388](0388-every-message-in-the-chat.md), [0414](0414-instagram-in-the-inbox.md) |
| [0130](0130-replies-from-the-care-inbox.md) | Replies from the Care inbox | 2026-10-12 | accepted |  |
| [0131](0131-care-people.md) | Each client's Care person | 2026-10-12 | accepted | [0413](0413-leads-for-growth.md) |
| [0132](0132-the-reply-clock.md) | The reply clock | 2026-10-12 | accepted | [0322](0322-care-times.md) |
| [0133](0133-the-after-hours-reply.md) | The after-hours reply | 2026-10-12 | accepted | [0375](0375-the-whatsapp-menu.md) |
| [0134](0134-care-cover.md) | Days off and cover for the Care team | 2026-10-12 | accepted |  |
| [0135](0135-city-matters.md) | City matters | 2026-10-12 | accepted |  |
| [0136](0136-care-names.md) | The name a client knows their Care person by | 2026-10-12 | accepted |  |
| [0137](0137-last-contact-in-the-crm.md) | A client's last contact in the CRM | 2026-10-12 | accepted |  |
| [0138](0138-strangers-in-the-inbox.md) | Chats from numbers we don't know | 2026-10-12 | accepted | [0396](0396-whoever-writes-is-a-lead.md) |
| [0139](0139-care-shifts.md) | Care on shift | 2026-10-12 | accepted |  |
| [0140](0140-the-client-panel.md) | The client beside their chat | 2026-10-12 | accepted |  |
| [0141](0141-quick-replies.md) | Quick replies | 2026-10-12 | accepted | [0283](0283-changed-and-deleted-while-unused.md) |
| [0142](0142-moving-every-client.md) | Moving every client, and technicians in the inbox | 2026-10-12 | accepted |  |
| [0143](0143-remedies.md) | Remedies | 2026-10-12 | accepted | [0315](0315-a-remedy-past-the-limit-given-by-one-who-may-approve-it.md) |
| [0144](0144-care-numbers.md) | The Care numbers | 2026-10-12 | accepted | [0375](0375-the-whatsapp-menu.md) |
| [0145](0145-technician-presets.md) | A technician's word from the job card | 2026-10-12 | accepted |  |
| [0146](0146-the-nightly-analytics-copy.md) | The nightly analytics copy | 2026-10-12 | accepted | [0196](0196-long-work-in-workflows.md) |
| [0147](0147-task-spans.md) | Task spans | 2026-10-12 | accepted | [0434](0434-task-exits.md) |
| [0148](0148-the-channel-rule.md) | The channel rule | 2026-10-12 | accepted | [0288](0288-attribution-and-conversions.md), [0399](0399-one-tap-on-an-ad-one-landing.md) |
| [0149](0149-lost-reasons.md) | Lost reasons | 2026-10-12 | accepted | [0268](0268-the-visits-design-check.md), [0320](0320-lead-stages.md) |
| [0150](0150-spend.md) | Spend | 2026-10-12 | accepted | [0288](0288-attribution-and-conversions.md), [0400](0400-ad-spend-from-the-ad-accounts.md) |
| [0151](0151-retention-figures.md) | Retention figures | 2026-10-12 | accepted |  |
| [0152](0152-standard-costs.md) | Standard costs | 2026-10-12 | accepted |  |
| [0153](0153-supply-and-credits-in-the-copy.md) | Supply and credits in the copy | 2026-10-12 | accepted |  |
| [0154](0154-targets-and-reporting-access.md) | Targets and reporting access | 2026-10-12 | accepted |  |
| [0155](0155-the-stock-place-tree.md) | The stock place tree | 2026-10-12 | accepted | [0451](0451-what-to-send-or-order.md) |
| [0156](0156-hair-systems-in-stock.md) | Hair systems in stock | 2026-10-12 | accepted | [0211](0211-packages.md) |
| [0157](0157-lots-and-expiry.md) | Lots and expiry | 2026-10-12 | accepted |  |
| [0158](0158-transfers-in-transit.md) | Transfers in transit | 2026-10-12 | accepted | [0378](0378-tools-and-kits.md), [0451](0451-what-to-send-or-order.md) |
| [0159](0159-stock-views-and-expiry.md) | Stock views and expiry | 2026-10-12 | accepted |  |
| [0160](0160-demand-and-opening-counts.md) | Demand ahead and opening counts | 2026-10-12 | accepted | [0451](0451-what-to-send-or-order.md) |
| [0161](0161-pieces-as-units.md) | Pieces as units | 2026-10-12 | accepted | [0291](0291-pieces-without-labels.md), [0378](0378-tools-and-kits.md) |
| [0162](0162-scanning-labels.md) | Scanning labels | 2026-10-12 | accepted | [0271](0271-the-technician-follow-ups.md) |
| [0163](0163-pieces-scanned-from-the-kit.md) | Pieces scanned from the kit | 2026-10-12 | accepted | [0291](0291-pieces-without-labels.md) |
| [0164](0164-the-kit-screen.md) | The kit screen | 2026-10-12 | accepted | [0378](0378-tools-and-kits.md) |
| [0165](0165-suppliers.md) | Suppliers | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md) |
| [0166](0166-purchase-orders.md) | Purchase orders | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md) |
| [0167](0167-receipts-and-landed-cost.md) | Receipts and landed cost | 2026-10-12 | accepted |  |
| [0168](0168-bills-in-books.md) | Bills in Books | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md), [0378](0378-tools-and-kits.md), [0428](0428-where-books-stands-and-why.md) |
| [0169](0169-supplier-claims.md) | Supplier claims | 2026-10-12 | accepted | [0270](0270-the-design-checks-api-side.md), [0273](0273-why-a-hair-system-failed.md), [0283](0283-changed-and-deleted-while-unused.md), [0372](0372-skus-and-supplier-gst.md) |
| [0170](0170-stock-photos.md) | Photographs of stock | 2026-10-12 | accepted |  |
| [0171](0171-vendor-credits.md) | Vendor credits | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md), [0428](0428-where-books-stands-and-why.md) |
| [0172](0172-supplier-scorecard.md) | Supplier scorecard | 2026-10-12 | accepted | [0438](0438-the-buying-screens-by-what-waits.md) |
| [0173](0173-matching-a-client-to-stock.md) | Matching a client to stock | 2026-10-12 | accepted |  |
| [0174](0174-custom-orders.md) | Custom orders | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md), [0427](0427-free-and-hand-recorded-custom-orders.md), [0428](0428-where-books-stands-and-why.md) |
| [0175](0175-custom-pieces-reserved.md) | Custom pieces reserved | 2026-10-12 | accepted |  |
| [0176](0176-custom-order-refunds.md) | Custom order refunds | 2026-10-12 | accepted | [0427](0427-free-and-hand-recorded-custom-orders.md) |
| [0177](0177-custom-orders-in-the-app.md) | Custom orders in the app | 2026-10-12 | accepted |  |
| [0178](0178-stock-at-risk.md) | Stock at risk | 2026-10-12 | accepted | [0408](0408-hair-details-missing.md) |
| [0179](0179-demand-forecast.md) | Demand forecast | 2026-10-12 | accepted |  |
| [0180](0180-supply-plan.md) | Supply plan | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md) |
| [0181](0181-tomorrows-kits.md) | Tomorrow's kits | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md) |
| [0182](0182-the-events-calendar.md) | The events calendar and the forecast on the Supply plan | 2026-10-12 | accepted |  |
| [0183](0183-forecast-accuracy.md) | Forecast accuracy | 2026-10-12 | accepted |  |
| [0184](0184-the-one-visit-range.md) | The one-visit range | 2026-10-12 | accepted |  |
| [0185](0185-cycle-counts.md) | Cycle counts | 2026-10-12 | accepted | [0372](0372-skus-and-supplier-gst.md), [0378](0378-tools-and-kits.md) |
| [0186](0186-usage-and-shrinkage.md) | Usage against expected, and shrinkage | 2026-10-12 | accepted | [0378](0378-tools-and-kits.md) |
| [0187](0187-recalls.md) | Recalls | 2026-10-12 | accepted | [0438](0438-the-buying-screens-by-what-waits.md) |
| [0188](0188-failure-rates-and-value-at-risk.md) | Failure rates and value at risk | 2026-10-12 | accepted | [0270](0270-the-design-checks-api-side.md), [0273](0273-why-a-hair-system-failed.md), [0438](0438-the-buying-screens-by-what-waits.md) |
| [0189](0189-the-staff-list-on-by-default.md) | The Staff list on by default | 2026-10-13 | accepted |  |
| [0190](0190-foreign-orders-judged-at-a-rate.md) | Foreign orders judged at a rate | 2026-10-13 | accepted |  |
| [0191](0191-a-replaced-piece-comes-off.md) | A replaced piece comes off | 2026-10-13 | accepted |  |
| [0192](0192-free-remakes.md) | Free remakes | 2026-10-13 | accepted |  |
| [0193](0193-the-rest-of-the-rules-in-the-console.md) | The rest of the rules in the console | 2026-10-13 | accepted |  |
| [0194](0194-the-build-on-workers-paid.md) | The build on Workers Paid | 2026-10-13 | accepted |  |
| [0195](0195-the-cron-a-job-at-a-time.md) | The cron a job at a time | 2026-10-13 | accepted |  |
| [0196](0196-long-work-in-workflows.md) | Long work in Workflows | 2026-10-13 | accepted, on the owner's ruling of 13 October 2026 |  |
| [0197](0197-one-inbound-port.md) | One inbound port | 2026-10-13 | accepted, on the owner's ruling of 13 October 2026 | [0276](0276-a-message-whatsapp-refuses.md) |
| [0198](0198-cities-as-data.md) | Cities as data | 2026-10-14 | accepted | [0283](0283-changed-and-deleted-while-unused.md) |
| [0199](0199-derived-state-in-the-domain.md) | Derived state in the domain | 2026-10-14 | accepted |  |
| [0200](0200-staging-tenants-of-its-own.md) | Staging's tenants of its own | 2026-10-14 | accepted | [0261](0261-razorpay-money-in-books.md), [0375](0375-the-whatsapp-menu.md) |
| [0201](0201-the-try-on-on-youcam.md) | The try-on on YouCam | 2026-10-14 | accepted |  |
| [0202](0202-razorpay-events-queued.md) | Razorpay's events are queued, and every queue has its dead letters | 2026-10-14 | accepted |  |
| [0203](0203-a-vendor-down-is-held-off.md) | A vendor that is down is held off, and a contact change waits in D1 | 2026-10-14 | accepted |  |
| [0204](0204-the-sites-price-pipeline-removed.md) | The site's price pipeline is removed | 2026-10-15 | accepted | [0213](0213-the-sites-second-copy-round.md), [0361](0361-prices-after-the-consultation.md), [0406](0406-service-your-own-patch.md) |
| [0205](0205-the-pipeline-as-it-runs.md) | The pipeline as it runs | 2026-10-15 | accepted |  |
| [0206](0206-trusted-types-and-a-nonce-per-page.md) | Trusted Types enforced, and a nonce on every page | 2026-10-15 | accepted |  |
| [0207](0207-closed-chats-archived.md) | Closed Care threads are archived out of D1 | 2026-10-15 | accepted |  |
| [0208](0208-the-console-redesigned.md) | The console redesigned: work first, Settings in one place, and two themes | 2026-10-15 | accepted | [0225](0225-the-console-on-a-desk-and-a-phone.md), [0301](0301-the-console-look-to-the-22-november-redesign.md), [0318](0318-care-team-beside-messages.md) |
| [0209](0209-paid-at-the-visit-by-upi.md) | Paid at the visit by UPI, while online payment is off | 2026-10-15 | accepted | [0257](0257-razorpay-only.md), [0427](0427-free-and-hand-recorded-custom-orders.md) |
| [0210](0210-booking-by-start-time.md) | Booking by start time | 2026-10-18 | accepted | [0223](0223-reach-from-home.md), [0287](0287-a-start-googles-drive-refused-is-not-offered.md), [0289](0289-who-takes-a-visit.md), [0290](0290-allotted-the-evening-before.md), [0370](0370-the-site-books-only-a-start-time.md) |
| [0211](0211-packages.md) | Packages | 2026-10-18 | accepted | [0348](0348-a-replacement-is-a-new-hair-system.md), [0361](0361-prices-after-the-consultation.md), [0429](0429-a-clients-own-service-interval.md), [0431](0431-add-ons.md) |
| [0212](0212-editing-in-place.md) | Editing in place | 2026-10-18 | accepted | [0313](0313-the-settings-screens-to-the-22-november-redesign.md), [0314](0314-change-everywhere-and-forms-in-a-grid.md), [0450](0450-one-design-standard.md) |
| [0213](0213-the-sites-second-copy-round.md) | The site's second copy round | 2026-10-19 | accepted | [0263](0263-the-home-pages-order-and-bands.md), [0279](0279-one-rule-for-paying-and-the-tagline-as-written.md), [0346](0346-the-sites-visit-lengths.md) |
| [0214](0214-from-the-site-into-the-app.md) | From the site into the app, and the look on the page | 2026-10-19 | accepted | [0217](0217-the-try-ons-photo-taken-and-looked-at.md), [0285](0285-every-site-booking-is-a-sign-in.md) |
| [0215](0215-the-range-as-a-table.md) | The range as a table | 2026-10-19 | accepted | [0373](0373-the-hair-system-pages.md), [0380](0380-the-ranges-cards-and-links.md) |
| [0216](0216-the-sites-polish-pass.md) | The site's polish pass | 2026-10-19 | accepted | [0262](0262-the-sites-typeface-and-palette.md), [0263](0263-the-home-pages-order-and-bands.md) |
| [0217](0217-the-try-ons-photo-taken-and-looked-at.md) | The try-on's photo, taken and looked at; no question of where the hair loss is | 2026-10-19 | accepted | [0219](0219-one-line-consents.md) |
| [0218](0218-refer-opens-at-the-first-consultation.md) | Refer opens at the first consultation | 2026-10-19 | accepted |  |
| [0219](0219-one-line-consents.md) | One-line consents, with the full notice a link away | 2026-10-19 | accepted | [0364](0364-the-form-in-the-city-hero.md), [0455](0455-the-photo-notice-says-what-they-are-for.md) |
| [0220](0220-opening-a-city-from-india-posts-pincodes.md) | Opening a city from India Post's pincodes | 2026-10-25 | accepted | [0221](0221-launches-scheduled-paused-and-checked.md), [0347](0347-a-pincodes-neighbourhoods.md), [0424](0424-a-city-with-no-pincode.md) |
| [0221](0221-launches-scheduled-paused-and-checked.md) | Launches scheduled, paused and checked first | 2026-10-25 | accepted | [0224](0224-demand-and-the-next-to-open.md) |
| [0222](0222-consumables-short-of-expected.md) | Consumables short of what a visit expects are said why, and checked | 2026-10-25 | accepted |  |
| [0223](0223-reach-from-home.md) | Reach from home, drawn on the city's map and checked at the address | 2026-10-26 | accepted | [0289](0289-who-takes-a-visit.md) |
| [0224](0224-demand-and-the-next-to-open.md) | Demand, and the next pincodes to open | 2026-10-26 | accepted |  |
| [0225](0225-the-console-on-a-desk-and-a-phone.md) | The console on a desk and a phone, to the November redesign | 2026-11-02 | accepted | [0226](0226-the-console-frame-redesigned.md), [0227](0227-today-by-home-and-tasks-as-one-table.md), [0229](0229-dispatch-and-booking-redesigned.md), [0230](0230-clients-redesigned.md), [0231](0231-messages-redesigned.md), [0232](0232-technicians-stock-and-money-redesigned.md), [0233](0233-settings-redesigned.md), [0235](0235-full-size-check-fixes.md), [0236](0236-second-design-pass.md), [0462](0462-one-sheet-one-drawer-one-menu.md) |
| [0226](0226-the-console-frame-redesigned.md) | The console's frame, to the November redesign | 2026-11-02 | accepted | [0228](0228-the-header-city-within-a-persons-reach.md) |
| [0227](0227-today-by-home-and-tasks-as-one-table.md) | Today by home, and Tasks as one table | 2026-11-02 | accepted | [0228](0228-the-header-city-within-a-persons-reach.md), [0238](0238-third-design-pass.md), [0282](0282-tasks-chosen-together.md) |
| [0228](0228-the-header-city-within-a-persons-reach.md) | The header's city, within a person's reach | 2026-11-02 | accepted |  |
| [0229](0229-dispatch-and-booking-redesigned.md) | Dispatch and booking, to the November redesign | 2026-11-02 | accepted |  |
| [0230](0230-clients-redesigned.md) | Clients and a client's page, to the November redesign | 2026-11-02 | accepted |  |
| [0231](0231-messages-redesigned.md) | Messages, to the November redesign | 2026-11-02 | accepted | [0238](0238-third-design-pass.md) |
| [0232](0232-technicians-stock-and-money-redesigned.md) | A technician's page, Stock and Money, to the November redesign | 2026-11-02 | accepted | [0238](0238-third-design-pass.md) |
| [0233](0233-settings-redesigned.md) | Settings, to the November redesign | 2026-11-02 | accepted | [0234](0234-every-settings-page-aligned.md) |
| [0234](0234-every-settings-page-aligned.md) | Every Settings page in the redesign's look | 2026-11-02 | accepted |  |
| [0235](0235-full-size-check-fixes.md) | The redesign checked at full size, and what it changed | 2026-11-02 | accepted | [0374](0374-the-consoles-phone-screens.md) |
| [0236](0236-second-design-pass.md) | The second design pass: heads, folded lists, items, and each thing where it is used | 2026-11-02 | accepted | [0237](0237-every-list-sorts.md), [0238](0238-third-design-pass.md) |
| [0237](0237-every-list-sorts.md) | Every list sorts, a long one narrows, and its heads stand over their figures | 2026-11-02 | accepted |  |
| [0238](0238-third-design-pass.md) | Third design pass: one home, the chat's column, a record's facts beside its head, Inventory's one row of tabs | 2026-11-02 | accepted |  |
| [0239](0239-technician-light-look.md) | The technician app's new look: white, navy and Plex, screen by screen | 2026-11-10 | accepted | [0450](0450-one-design-standard.md), [0459](0459-one-page-for-every-part.md) |
| [0240](0240-consultation-rules-and-inches.md) | A consultation uses nothing from the kit, a first fit takes the profile, and the head is measured in inches | 2026-11-10 | accepted |  |
| [0241](0241-tab-shell-today-and-me.md) | The technician app's tab bar, Today redrawn, and Me with sign out | 2026-11-10 | accepted |  |
| [0242](0242-client-record.md) | A client's record for the technicians: alerts, the handoff note, and their history | 2026-11-11 | accepted | [0397](0397-merging-two-clients.md) |
| [0243](0243-job-and-the-door.md) | The job and the door in the new look | 2026-11-11 | accepted |  |
| [0244](0244-the-visit-engine.md) | The visit engine, its plan, and the photographs | 2026-11-11 | accepted | [0245](0245-the-steps.md) |
| [0245](0245-the-steps.md) | The visit's steps in the new look | 2026-11-12 | accepted | [0246](0246-closed-and-sent-back.md), [0258](0258-the-technician-design-pass.md), [0296](0296-no-empty-reference-photograph.md), [0404](0404-two-profile-pages-and-a-silent-store.md) |
| [0246](0246-closed-and-sent-back.md) | Closed, and a step sent back | 2026-11-11 | accepted |  |
| [0247](0247-the-steps-left.md) | The steps left from PR 7 | 2026-11-11 | accepted | [0462](0462-one-sheet-one-drawer-one-menu.md) |
| [0248](0248-safety.md) | A technician's safety on a visit | 2026-11-11 | accepted |  |
| [0249](0249-schedule-kit-and-me.md) | Schedule, Kit and Me | 2026-11-11 | accepted | [0258](0258-the-technician-design-pass.md), [0298](0298-past-weeks-on-schedule.md), [0378](0378-tools-and-kits.md) |
| [0250](0250-guides-and-alerts.md) | Guides and alerts | 2026-11-11 | accepted | [0378](0378-tools-and-kits.md) |
| [0251](0251-hindi-and-the-sign-in.md) | Hindi on every screen, and the sign-in redrawn | 2026-11-11 | accepted | [0280](0280-the-technician-apps-hindi-corrected.md) |
| [0252](0252-client-app-redesign.md) | The client app redrawn: four tabs, the profile, and the client's look | 2026-11-12 | accepted | [0295](0295-the-consoles-first-load.md), [0450](0450-one-design-standard.md) |
| [0253](0253-replacement-when-due-and-change-of-hair-system.md) | Changing hair system at the replacement booking, and when a replacement is booked | 2026-11-12 | accepted | [0348](0348-a-replacement-is-a-new-hair-system.md) |
| [0254](0254-client-signs-off-the-fit.md) | The client signs off the fit | 2026-11-12 | accepted |  |
| [0255](0255-client-alerts-and-push.md) | Client alerts and push, and the live visit | 2026-11-12 | accepted |  |
| [0256](0256-fit-guarantee-setting.md) | The fit guarantee's days as a setting, and a claim as a Tasks row | 2026-11-12 | accepted |  |
| [0257](0257-razorpay-only.md) | Razorpay is the only way to pay | 2026-11-12 | accepted | [0279](0279-one-rule-for-paying-and-the-tagline-as-written.md) |
| [0258](0258-the-technician-design-pass.md) | The technician app's design pass | 2026-11-12 | accepted | [0268](0268-the-visits-design-check.md) |
| [0259](0259-the-issue-log.md) | The issue log | 2026-11-16 | accepted |  |
| [0260](0260-ratings.md) | Ratings | 2026-11-16 | accepted |  |
| [0261](0261-razorpay-money-in-books.md) | Razorpay's money in Books, from payment to the bank | 2026-11-17 | accepted | [0274](0274-gst-on.md), [0402](0402-the-fee-read-from-the-payouts-payments.md), [0415](0415-gst-by-what-is-sold.md) |
| [0262](0262-the-sites-typeface-and-palette.md) | The site's typeface and palette | 2026-11-17 | accepted | [0266](0266-the-sites-header-book-and-focus-ring.md), [0450](0450-one-design-standard.md) |
| [0263](0263-the-home-pages-order-and-bands.md) | The home page's order and bands | 2026-11-17 | accepted | [0344](0344-call-beside-whatsapp-and-careers.md), [0373](0373-the-hair-system-pages.md), [0380](0380-the-ranges-cards-and-links.md), [0386](0386-the-sites-header-menu-and-footer.md) |
| [0264](0264-the-hero-restyled.md) | The hero, restyled | 2026-11-17 | accepted | [0353](0353-the-gurgaon-heros-wide-cut.md) |
| [0265](0265-book-and-try-on-the-client-apps-look.md) | `/book` and `/try` on the client app's look | 2026-11-17 | accepted | [0269](0269-the-one-visits-note-on-book.md), [0371](0371-the-try-on-opens-on-one-screen.md) |
| [0266](0266-the-sites-header-book-and-focus-ring.md) | The site's header Book and focus ring | 2026-11-17 | accepted |  |
| [0267](0267-the-technician-design-check.md) | The technician app's design check | 2026-11-17 | accepted | [0268](0268-the-visits-design-check.md), [0270](0270-the-design-checks-api-side.md) |
| [0268](0268-the-visits-design-check.md) | The visit's design check | 2026-11-17 | accepted | [0407](0407-the-patch-they-wear.md) |
| [0269](0269-the-one-visits-note-on-book.md) | The one visit's note on `/book` | 2026-11-17 | accepted | [0272](0272-the-one-visit-is-paid-through-razorpay-only.md) |
| [0270](0270-the-design-checks-api-side.md) | The design check's API side | 2026-11-17 | accepted | [0271](0271-the-technician-follow-ups.md), [0273](0273-why-a-hair-system-failed.md) |
| [0271](0271-the-technician-follow-ups.md) | The technician follow-ups | 2026-11-17 | accepted |  |
| [0272](0272-the-one-visit-is-paid-through-razorpay-only.md) | The one visit is paid through Razorpay only | 2026-11-17 | accepted | [0361](0361-prices-after-the-consultation.md) |
| [0273](0273-why-a-hair-system-failed.md) | Why a hair system failed | 2026-11-18 | accepted |  |
| [0274](0274-gst-on.md) | GST on: prices with their GST, and every invoice line and fee carrying its tax | 2026-11-18 | accepted | [0357](0357-whole-rupees-after-a-code.md), [0415](0415-gst-by-what-is-sold.md) |
| [0275](0275-the-apps-phase-2-pairs-retired.md) | The apps' Phase 2 fidelity pairs retired | 2026-11-18 | accepted |  |
| [0276](0276-a-message-whatsapp-refuses.md) | A message WhatsApp refuses | 2026-11-18 | accepted, on the owner's rulings of 18 November 2026 | [0442](0442-new-wording-goes-to-whatsapp.md) |
| [0277](0277-alerts-that-come-sooner.md) | Alerts that come sooner | 2026-11-18 | accepted, on the owner's approval of the QA run's fix plan, 18 November 2026 |  |
| [0278](0278-a-technician-in-training-takes-no-visits.md) | A technician in training takes no visits | 2026-11-18 | accepted, on the owner's ruling of 18 November 2026 |  |
| [0279](0279-one-rule-for-paying-and-the-tagline-as-written.md) | One rule for paying, and the tagline as written | 2026-11-19 | accepted |  |
| [0280](0280-the-technician-apps-hindi-corrected.md) | The technician app's Hindi corrected, and the job card's arrival named | 2026-11-19 | accepted |  |
| [0281](0281-the-consoles-first-load-counts-today.md) | The console's first load counts Today, and Today holds its room | 2026-11-19 | accepted | [0284](0284-the-first-screen-and-the-precache.md) |
| [0282](0282-tasks-chosen-together.md) | Tasks chosen together, and the keys a desk moves by | 2026-11-19 | accepted |  |
| [0283](0283-changed-and-deleted-while-unused.md) | What ops configure is changed, and deleted while nothing uses it | 2026-11-19 | accepted | [0354](0354-deleting-links-that-converted-no-one.md) |
| [0284](0284-the-first-screen-and-the-precache.md) | A phone app's budget counts its first screen, and its precache has a ceiling of its own | 2026-11-19 | accepted | [0462](0462-one-sheet-one-drawer-one-menu.md), [0464](0464-one-message-one-question.md) |
| [0285](0285-every-site-booking-is-a-sign-in.md) | Every booking on the site asks the WhatsApp code, and signs the client in | 2026-11-19 | accepted, on the owner's rulings of 19 November 2026 | [0395](0395-the-questions-once-booked.md) |
| [0286](0286-the-icons-are-the-mark.md) | The browser's and the home screen's icons are the mark | 2026-11-19 | accepted, on the owner's ruling of 19 November 2026 | [0312](0312-the-consoles-favicon-everywhere.md), [0409](0409-the-new-logo.md) |
| [0287](0287-a-start-googles-drive-refused-is-not-offered.md) | A start Google's drive leaves no room for is not offered again | 2026-11-19 | accepted, on the owner's go-ahead of 19 November 2026 | [0294](0294-learned-drive-times.md) |
| [0288](0288-attribution-and-conversions.md) | Attribution and conversions | 2026-11-20 | accepted, on the owner's brief and rulings of 20 November 2026 | [0324](0324-the-weekly-dashboard.md), [0345](0345-click-to-whatsapp-conversions.md), [0351](0351-a-campaign-links-landing.md), [0352](0352-metas-cookies-as-sent.md), [0355](0355-converted-clients-audiences.md), [0362](0362-tryon-look-shared.md), [0363](0363-the-number-proved-and-the-area-first.md), [0389](0389-how-they-heard-of-us-from-the-channel.md), [0393](0393-fit-revenue-and-total-revenue.md), [0396](0396-whoever-writes-is-a-lead.md), [0398](0398-staging-sends-meta-nothing.md), [0399](0399-one-tap-on-an-ad-one-landing.md), [0400](0400-ad-spend-from-the-ad-accounts.md), [0403](0403-the-other-ads.md), [0421](0421-one-campaign-link-a-person.md) |
| [0289](0289-who-takes-a-visit.md) | Who takes a visit: a radius in km, an overflow ring, and the least cost | 2026-11-22 | accepted | [0290](0290-allotted-the-evening-before.md), [0293](0293-steering-booking-times.md) |
| [0290](0290-allotted-the-evening-before.md) | A visit's technician is fixed the evening before | 2026-11-22 | accepted | [0292](0292-room-made-at-booking.md), [0297](0297-drafts-off-a-day-that-no-longer-fits.md), [0420](0420-the-demo-and-the-hair-patch.md) |
| [0291](0291-pieces-without-labels.md) | A piece without a label never stops the fit | 2026-11-22 | accepted |  |
| [0292](0292-room-made-at-booking.md) | Booking moves a draft to make room | 2026-11-22 | accepted |  |
| [0293](0293-steering-booking-times.md) | Clients are steered to the times that drive least | 2026-11-22 | accepted |  |
| [0294](0294-learned-drive-times.md) | Drive times are learned from our own drives | 2026-11-22 | accepted |  |
| [0295](0295-the-consoles-first-load.md) | The console's first load is held to 175 KB | 2026-11-23 | accepted |  |
| [0296](0296-no-empty-reference-photograph.md) | A guided task draws no reference photograph until it has one | 2026-11-23 | accepted |  |
| [0297](0297-drafts-off-a-day-that-no-longer-fits.md) | A draft its day no longer fits is moved, and two cities are checked a run | 2026-11-23 | accepted |  |
| [0298](0298-past-weeks-on-schedule.md) | Schedule goes back to past weeks, and never past this one | 2026-11-23 | accepted | [0384](0384-drives-on-past-days-and-the-console.md) |
| [0299](0299-fit-today.md) | Fit today: a consultation becomes the fit at the door | 2026-11-23 | accepted | [0425](0425-clients-who-wear-their-own-hair-patch.md) |
| [0300](0300-payment-links-on-whatsapp.md) | Payment links on WhatsApp, through our own address | 2026-11-23 | accepted | [0344](0344-call-beside-whatsapp-and-careers.md), [0359](0359-reminder-and-nudges.md), [0418](0418-app-bookings-get-no-razorpay-texts.md) |
| [0301](0301-the-console-look-to-the-22-november-redesign.md) | The console's look, to the 22 November redesign | 2026-11-23 | accepted | [0304](0304-the-work-screens-to-the-22-november-redesign.md) |
| [0302](0302-tasks-written-by-hand.md) | Tasks written by hand | 2026-11-23 | accepted |  |
| [0303](0303-snoozing-a-task.md) | Snoozing a task | 2026-11-23 | accepted | [0307](0307-the-people-rulings.md), [0411](0411-snoozed-tasks-in-view.md) |
| [0304](0304-the-work-screens-to-the-22-november-redesign.md) | The Work screens, to the 22 November redesign | 2026-11-23 | accepted | [0306](0306-the-people-screens-to-the-22-november-redesign.md) |
| [0305](0305-a-technicians-start-date.md) | A technician's start date | 2026-11-24 | accepted |  |
| [0306](0306-the-people-screens-to-the-22-november-redesign.md) | The People screens, to the 22 November redesign | 2026-11-24 | accepted | [0307](0307-the-people-rulings.md), [0397](0397-merging-two-clients.md) |
| [0307](0307-the-people-rulings.md) | The People rulings | 2026-11-24 | accepted |  |
| [0308](0308-the-inventory-screens-to-the-22-november-redesign.md) | The Inventory screens, to the 22 November redesign | 2026-11-24 | accepted | [0438](0438-the-buying-screens-by-what-waits.md), [0451](0451-what-to-send-or-order.md) |
| [0309](0309-the-requests-and-money-screens-to-the-22-november-redesign.md) | The Requests and Money screens, to the 22 November redesign | 2026-11-24 | accepted |  |
| [0310](0310-the-growth-and-reports-screens-to-the-22-november-redesign.md) | The Growth and Reports screens, to the 22 November redesign | 2026-11-24 | accepted |  |
| [0311](0311-dated-technician-grades.md) | Dated technician grades | 2026-11-24 | accepted |  |
| [0312](0312-the-consoles-favicon-everywhere.md) | The console's favicon, everywhere | 2026-11-24 | accepted, on the owner's ruling of 24 November 2026 | [0409](0409-the-new-logo.md) |
| [0313](0313-the-settings-screens-to-the-22-november-redesign.md) | The Settings screens, to the 22 November redesign | 2026-11-24 | accepted | [0374](0374-the-consoles-phone-screens.md), [0450](0450-one-design-standard.md) |
| [0314](0314-change-everywhere-and-forms-in-a-grid.md) | Change everywhere, and forms in a grid | 2026-11-24 | accepted | [0316](0316-every-console-action-an-icon.md), [0374](0374-the-consoles-phone-screens.md), [0450](0450-one-design-standard.md), [0477](0477-a-value-changes-in-a-step-with-undo.md) |
| [0315](0315-a-remedy-past-the-limit-given-by-one-who-may-approve-it.md) | A remedy past the limit, given by one who may approve it | 2026-11-24 | accepted |  |
| [0316](0316-every-console-action-an-icon.md) | Every console action an icon | 2026-11-25 | superseded by 0460 on 25 December 2026: the main act is in words, the rest one icon a verb | [0450](0450-one-design-standard.md), [0460](0460-the-main-act-in-words.md) |
| [0317](0317-targets-progress.md) | Targets progress | 2026-11-25 | accepted |  |
| [0318](0318-care-team-beside-messages.md) | Care team beside Messages | 2026-11-25 | accepted |  |
| [0319](0319-rules-that-hold-together.md) | Rules that hold together | 2026-11-25 | accepted | [0439](0439-the-flow-engine.md) |
| [0320](0320-lead-stages.md) | A lead's stages, and a lead lost | 2026-11-25 | accepted | [0413](0413-leads-for-growth.md) |
| [0321](0321-the-gurgaon-page.md) | The Gurgaon page paid ads land on | 2026-11-25 | accepted | [0326](0326-one-page-per-city.md), [0353](0353-the-gurgaon-heros-wide-cut.md) |
| [0322](0322-care-times.md) | Customer Care's times, to the minute | 2026-11-25 | accepted |  |
| [0323](0323-the-unanswered-lead-alert.md) | The unanswered-lead alert | 2026-11-25 | superseded by 0388 | [0388](0388-every-message-in-the-chat.md) |
| [0324](0324-the-weekly-dashboard.md) | The weekly dashboard | 2026-11-25 | accepted |  |
| [0325](0325-search-pages-and-opening-hours.md) | Search pages and the business's opening hours | 2026-11-25 | accepted | [0326](0326-one-page-per-city.md), [0346](0346-the-sites-visit-lengths.md), [0387](0387-hair-patch.md) |
| [0326](0326-one-page-per-city.md) | One page per city, and one footer | 2026-11-26 | accepted | [0327](0327-a-city-switched-off.md), [0344](0344-call-beside-whatsapp-and-careers.md), [0364](0364-the-form-in-the-city-hero.md), [0386](0386-the-sites-header-menu-and-footer.md) |
| [0327](0327-a-city-switched-off.md) | A city switched off | 2026-11-26 | accepted |  |
| [0328](0328-a-notice-in-its-own-wash.md) | A notice in its own wash, one empty state, and every option in view | 2026-11-29 | accepted |  |
| [0329](0329-filters-on-pills-and-dates-one-way.md) | Filters on pills, a period on one pill, and dates written one way | 2026-11-29 | accepted |  |
| [0330](0330-technicians-and-their-pay-as-drawn.md) | Technicians and their pay, as the redesign draws them | 2026-11-29 | accepted |  |
| [0331](0331-a-clients-pages-as-drawn.md) | A client's pages, as the redesign draws them | 2026-11-29 | accepted |  |
| [0332](0332-the-rest-as-drawn.md) | The rest of the screens, as the redesign draws them | 2026-11-29 | accepted |  |
| [0333](0333-the-last-screens-as-drawn.md) | The last of the screens, as the redesign draws them | 2026-11-29 | accepted | [0450](0450-one-design-standard.md) |
| [0334](0334-the-areas.md) | The areas: each route, rule, task and alert in one, before roles decide | 2026-11-29 | accepted | [0343](0343-each-route-names-its-area.md) |
| [0335](0335-roles.md) | Roles: the built-in ones, the business's own, and who holds which | 2026-11-29 | accepted |  |
| [0336](0336-the-roles-screens.md) | The roles screens: Roles, a person's roles on Staff, and what they'll see | 2026-11-29 | accepted | [0343](0343-each-route-names-its-area.md) |
| [0337](0337-the-switch.md) | The switch: roles decide, with a week to switch back | 2026-11-29 | accepted | [0343](0343-each-route-names-its-area.md) |
| [0338](0338-every-use.md) | Discount codes: every use | 2026-11-30 | accepted | [0392](0392-rows-deleted-together-totals-and-periods.md), [0393](0393-fit-revenue-and-total-revenue.md) |
| [0339](0339-frappe-hr-sync.md) | Frappe HR: people and leave kept in step with the console | 2026-11-30 | accepted |  |
| [0340](0340-grants-dropped.md) | Grants dropped: roles decide alone | 2026-11-30 | accepted | [0342](0342-grants-dropped-before-launch.md) |
| [0341](0341-payroll-through-frappe.md) | Payroll through Frappe HR: visit pay, expenses, Books and payslips | 2026-11-30 | accepted | [0482](0482-pay-goes-by-the-payslip.md) |
| [0342](0342-grants-dropped-before-launch.md) | Grants dropped before launch | 2026-11-30 | accepted |  |
| [0343](0343-each-route-names-its-area.md) | Each route names its area alone | 2026-11-30 | accepted |  |
| [0344](0344-call-beside-whatsapp-and-careers.md) | Call beside WhatsApp, and Careers in the footer | 2026-11-30 | accepted | [0386](0386-the-sites-header-menu-and-footer.md) |
| [0345](0345-click-to-whatsapp-conversions.md) | Click-to-WhatsApp ads' conversions | 2026-11-30 | accepted |  |
| [0346](0346-the-sites-visit-lengths.md) | The site's visit lengths are its own | 2026-12-01 | accepted, on the owner's ruling of 1 December 2026 |  |
| [0347](0347-a-pincodes-neighbourhoods.md) | A pincode's neighbourhoods | 2026-12-01 | accepted, on the owner's ruling of 1 December 2026 |  |
| [0348](0348-a-replacement-is-a-new-hair-system.md) | A replacement is priced as a new hair system | 2026-12-01 | accepted, on the owner's ruling of 1 December 2026 | [0361](0361-prices-after-the-consultation.md) |
| [0349](0349-stock-movements-from-a-file.md) | Stock movements from a file | 2026-12-01 | accepted, on the owner's ruling of 1 December 2026 | [0372](0372-skus-and-supplier-gst.md) |
| [0350](0350-the-consoles-speed.md) | The console's speed | 2026-12-02 | accepted, on the owner's ruling of 2 December 2026 |  |
| [0351](0351-a-campaign-links-landing.md) | A campaign link's landing | 2026-12-02 | accepted, on the owner's ruling of 2 December 2026 | [0380](0380-the-ranges-cards-and-links.md), [0387](0387-hair-patch.md) |
| [0352](0352-metas-cookies-as-sent.md) | Meta's cookies when sent, and what Google Ads imports | 2026-12-02 | accepted, on the owner's ruling of 2 December 2026 |  |
| [0353](0353-the-gurgaon-heros-wide-cut.md) | The Gurgaon hero's wide cut, and "See your new look" | 2026-12-02 | accepted, on the owner's feedback of 2 December 2026 | [0360](0360-the-gurgaon-hero-shows-transformations.md) |
| [0354](0354-deleting-links-that-converted-no-one.md) | Deleting a campaign link that converted no one | 2026-12-02 | accepted, on the owner's ruling of 2 December 2026 |  |
| [0355](0355-converted-clients-audiences.md) | Converted clients lists on Google and Meta | 2026-12-02 | accepted, on the owner's brief of 2 December 2026 | [0398](0398-staging-sends-meta-nothing.md) |
| [0357](0357-whole-rupees-after-a-code.md) | What the client pays after a code is a whole rupee | 2026-12-02 | accepted, on the owner's rulings of 2 December 2026 |  |
| [0358](0358-the-fit-is-paid-before-it-starts.md) | The fit is paid before it starts | 2026-12-02 | accepted, on the owner's rulings of 2 December 2026 | [0406](0406-service-your-own-patch.md), [0432](0432-an-advance-on-the-fit.md) |
| [0359](0359-reminder-and-nudges.md) | A reminder before a consultation, and the nudges | 2026-12-02 | accepted, on the owner's brief of 2 December 2026 | [0425](0425-clients-who-wear-their-own-hair-patch.md) |
| [0360](0360-the-gurgaon-hero-shows-transformations.md) | The Gurgaon hero shows transformations | 2026-12-03 | accepted, on the owner's approval of 3 December 2026 |  |
| [0361](0361-prices-after-the-consultation.md) | Prices after the consultation, and a first fit in its parts | 2026-12-03 | accepted, on the owner's rulings of 3 December 2026 | [0425](0425-clients-who-wear-their-own-hair-patch.md) |
| [0362](0362-tryon-look-shared.md) | A try-on look shared, a retargeting signal and never a lead | 2026-12-03 | accepted, on the owner's rulings of 3 December 2026 | [0398](0398-staging-sends-meta-nothing.md), [0416](0416-the-try-on-notice-tells-of-a-call.md) |
| [0363](0363-the-number-proved-and-the-area-first.md) | The number proved and the area on /book's first page | 2026-12-06 | accepted, on the owner's approval of 4 December 2026 | [0364](0364-the-form-in-the-city-hero.md) |
| [0364](0364-the-form-in-the-city-hero.md) | The booking form in a city page's hero | 2026-12-06 | accepted, on the owner's approval of 6 December 2026 | [0371](0371-the-try-on-opens-on-one-screen.md) |
| [0365](0365-posthog.md) | PostHog measures the site and the client app | 2026-12-06 | accepted, on the owner's rulings of 6 December 2026 | [0390](0390-a-clients-name-and-number-in-posthog.md) |
| [0366](0366-posthog-cohorts-in-the-console.md) | PostHog's cohorts in the console | 2026-12-06 | accepted, on the owner's rulings of 6 December 2026 | [0391](0391-cohorts-before-a-booking.md), [0423](0423-cohorts-by-the-day-they-joined.md) |
| [0367](0367-messaging-a-cohort.md) | Messaging a cohort | 2026-12-07 | accepted, on the owner's rulings of 6 December 2026 | [0391](0391-cohorts-before-a-booking.md), [0423](0423-cohorts-by-the-day-they-joined.md) |
| [0368](0368-console-columns-by-what-they-hold.md) | The console's table columns, as wide as what they hold | 2026-12-06 | accepted, on the owner's ruling of 6 December 2026 | [0392](0392-rows-deleted-together-totals-and-periods.md) |
| [0369](0369-glyphs-from-lucide.md) | Glyphs from Lucide: four in the house set, and the console's navigation | 2026-12-06 | accepted, on the owner's brief of 6 December 2026 and their rulings that day | [0382](0382-every-icon-lucides.md) |
| [0370](0370-the-site-books-only-a-start-time.md) | The site books only a start time | 2026-12-07 | accepted, on the owner's approval of 6 December 2026 |  |
| [0371](0371-the-try-on-opens-on-one-screen.md) | The try-on opens on one screen | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 |  |
| [0372](0372-skus-and-supplier-gst.md) | Consumables are bought and sent in SKUs, and supplier bills carry GST | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 |  |
| [0373](0373-the-hair-system-pages.md) | The hair systems' own pages | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 | [0380](0380-the-ranges-cards-and-links.md), [0386](0386-the-sites-header-menu-and-footer.md), [0387](0387-hair-patch.md) |
| [0374](0374-the-consoles-phone-screens.md) | The console's phone screens | 2026-12-07 | accepted, on the owner's rulings of 7 December 2026 |  |
| [0375](0375-the-whatsapp-menu.md) | The WhatsApp menu | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 | [0376](0376-booking-inside-whatsapp.md), [0379](0379-the-try-on-inside-whatsapp.md), [0388](0388-every-message-in-the-chat.md), [0406](0406-service-your-own-patch.md) |
| [0376](0376-booking-inside-whatsapp.md) | Booking inside WhatsApp | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 | [0379](0379-the-try-on-inside-whatsapp.md), [0383](0383-an-address-with-no-place-on-the-map.md), [0385](0385-the-questions-before-a-visit.md), [0406](0406-service-your-own-patch.md), [0417](0417-the-form-finds-the-building.md) |
| [0377](0377-messages-in-hindi.md) | Messages in Hindi | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 |  |
| [0378](0378-tools-and-kits.md) | Technicians' tools, their kits, and what they ask for | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 |  |
| [0379](0379-the-try-on-inside-whatsapp.md) | The try-on inside WhatsApp | 2026-12-07 | accepted, on the owner's approval of 7 December 2026 |  |
| [0380](0380-the-ranges-cards-and-links.md) | The range's cards on the home page, and links to it | 2026-12-08 | accepted, on the owner's rulings of 6 and 8 December 2026 |  |
| [0381](0381-a-photo-sent-in-the-chat.md) | A photo sent in the chat | 2026-12-08 | accepted, on the owner's ruling of 8 December 2026 | [0410](0410-photos-in-the-chat.md) |
| [0382](0382-every-icon-lucides.md) | Every icon Lucide's | 2026-12-07 | accepted, on the owner's ruling of 7 December 2026, from a board of each icon beside Lucide's | [0386](0386-the-sites-header-menu-and-footer.md) |
| [0383](0383-an-address-with-no-place-on-the-map.md) | An address with no place on the map | 2026-12-08 | accepted, on the owner's approval of 8 December 2026 | [0395](0395-the-questions-once-booked.md) |
| [0384](0384-drives-on-past-days-and-the-console.md) | The drive to a visit shows on past days, and on the console | 2026-12-08 | accepted, on the owner's approval of 8 December 2026 |  |
| [0385](0385-the-questions-before-a-visit.md) | The questions before a visit | 2026-12-08 | accepted, on the owner's approval of 8 December 2026 | [0395](0395-the-questions-once-booked.md) |
| [0386](0386-the-sites-header-menu-and-footer.md) | The site's header, menu and footer | 2026-12-08 | accepted, on the owner's approval of 8 December 2026, from drawings of each beside the ones it replaces |  |
| [0387](0387-hair-patch.md) | "Hair patch", everywhere a person reads it | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 | [0420](0420-the-demo-and-the-hair-patch.md) |
| [0388](0388-every-message-in-the-chat.md) | Every message in the chat, and an alert for each that waits | 2026-12-13 | accepted, on the owner's approval of 13 December 2026 | [0412](0412-message-alerts-beside-the-theme.md), [0413](0413-leads-for-growth.md) |
| [0389](0389-how-they-heard-of-us-from-the-channel.md) | How they heard of us, from the channel | 2026-12-13 | accepted, on the owner's approval of 13 December 2026 |  |
| [0390](0390-a-clients-name-and-number-in-posthog.md) | A client's name and number in PostHog | 2026-12-13 | accepted, on the owner's ruling of 13 December 2026 |  |
| [0391](0391-cohorts-before-a-booking.md) | Cohorts of people who have not booked yet | 2026-12-13 | accepted, on the owner's approval of the drawn page, 13 December 2026 | [0423](0423-cohorts-by-the-day-they-joined.md) |
| [0392](0392-rows-deleted-together-totals-and-periods.md) | Rows deleted together, a total row, and a period on every dated list | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 to the drawings |  |
| [0393](0393-fit-revenue-and-total-revenue.md) | Fit revenue and total revenue | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 |  |
| [0394](0394-activity-by-person-area-and-action.md) | Activity by person, area and action | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 to the drawings |  |
| [0395](0395-the-questions-once-booked.md) | The questions, once booked | 2026-12-13 | accepted, on the owner's approval of 13 December 2026 |  |
| [0396](0396-whoever-writes-is-a-lead.md) | Whoever writes is a lead | 2026-12-13 | accepted, on the owner's approval of 13 December 2026 |  |
| [0397](0397-merging-two-clients.md) | Merging two records of one client, and editing a name | 2026-12-13 | accepted, on the owner's approval of 13 December 2026 |  |
| [0398](0398-staging-sends-meta-nothing.md) | Staging sends Meta nothing | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 |  |
| [0399](0399-one-tap-on-an-ad-one-landing.md) | One tap on an ad is one landing | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 |  |
| [0400](0400-ad-spend-from-the-ad-accounts.md) | Ad spend from the ad accounts | 2026-12-13 | accepted, on the owner's ask of 13 December 2026 | [0426](0426-the-marketing-page.md) |
| [0401](0401-what-was-fitted-is-asked.md) | What was fitted is asked when a visit is closed by hand | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 |  |
| [0402](0402-the-fee-read-from-the-payouts-payments.md) | Razorpay's fee, read from the payments in its payout | 2026-12-13 | accepted, on the owner's yes of 13 December 2026 |  |
| [0403](0403-the-other-ads.md) | The ads neither Google nor Meta sells, and e-mail | 2026-12-13 | accepted, on the owner's ask of 13 December 2026 |  |
| [0404](0404-two-profile-pages-and-a-silent-store.md) | The hair profile in two pages, and a phone whose store stops answering | 2026-12-13 | accepted, on the owner's approval of 13 December 2026 |  |
| [0405](0405-a-write-holds-its-drawer.md) | A write is sent once, and its drawer waits for the answer | 2026-12-13 | accepted |  |
| [0406](0406-service-your-own-patch.md) | Service your own patch | 2026-12-14 | accepted, on the owner's rulings and approval of 13 December 2026 | [0425](0425-clients-who-wear-their-own-hair-patch.md) |
| [0407](0407-the-patch-they-wear.md) | The patch they wear that isn't ours | 2026-12-14 | accepted, on the owner's approval of the drawings on 13 December 2026 | [0413](0413-leads-for-growth.md), [0420](0420-the-demo-and-the-hair-patch.md), [0425](0425-clients-who-wear-their-own-hair-patch.md) |
| [0408](0408-hair-details-missing.md) | Hair details missing before a fit | 2026-12-14 | accepted, on the owner's rulings of 13 and 14 December 2026 |  |
| [0409](0409-the-new-logo.md) | The new logo | 2026-12-14 | accepted, on the owner's ruling of 14 December 2026 |  |
| [0410](0410-photos-in-the-chat.md) | Photos in the chat | 2026-12-14 | accepted, on the owner's approval of 14 December 2026 | [0414](0414-instagram-in-the-inbox.md) |
| [0411](0411-snoozed-tasks-in-view.md) | Snoozed tasks in view | 2026-12-14 | accepted, on the owner's approval of 14 December 2026 |  |
| [0412](0412-message-alerts-beside-the-theme.md) | Message alerts beside the theme | 2026-12-14 | accepted, on the owner's approval of 14 December 2026 |  |
| [0413](0413-leads-for-growth.md) | Leads are Growth's until their first fit | 2026-12-14 | accepted, on the owner's approval of the drawings on 14 December 2026 | [0416](0416-the-try-on-notice-tells-of-a-call.md), [0422](0422-one-profile-one-timeline.md), [0424](0424-a-city-with-no-pincode.md), [0425](0425-clients-who-wear-their-own-hair-patch.md), [0426](0426-the-marketing-page.md), [0433](0433-a-call-for-whoever-wrote-first.md) |
| [0414](0414-instagram-in-the-inbox.md) | Instagram's messages are read and answered in Chats | 2026-12-14 | accepted, on the owner's approval of the drawings on 14 December 2026 |  |
| [0415](0415-gst-by-what-is-sold.md) | Each visit is taxed as what it sells | 2026-12-15 | accepted, on the CA's answer the owner gave on 15 December 2026 | [0431](0431-add-ons.md), [0432](0432-an-advance-on-the-fit.md) |
| [0416](0416-the-try-on-notice-tells-of-a-call.md) | The try-on's notice tells of a call | 2026-12-15 | accepted, on the owner's approval of the words on 15 December 2026 |  |
| [0417](0417-the-form-finds-the-building.md) | The booking form inside WhatsApp finds the building on Google | 2026-12-15 | accepted, on the owner's approval of the drawings on 15 December 2026 |  |
| [0418](0418-app-bookings-get-no-razorpay-texts.md) | A visit booked in the app gets no text from Razorpay | 2026-12-15 | accepted, on the owner's ruling of 15 December 2026 |  |
| [0419](0419-a-number-not-checked.md) | A number nobody checked, and the record a mistyped one made | 2026-12-15 | accepted, on the owner's ruling of 15 December 2026 |  |
| [0420](0420-the-demo-and-the-hair-patch.md) | The demo, the hair patch's types, and a technician no message names | 2026-12-20 | accepted, on the owner's yes of 20 December 2026 |  |
| [0421](0421-one-campaign-link-a-person.md) | One campaign link a person, and ops' tag over it | 2026-12-20 | accepted, on the owner's approval of 20 December 2026 |  |
| [0422](0422-one-profile-one-timeline.md) | One profile a person, and their Timeline first | 2026-12-20 | accepted, on the owner's yes of 20 December 2026 |  |
| [0423](0423-cohorts-by-the-day-they-joined.md) | Cohorts by the day people joined, and where each stands | 2026-12-20 | accepted, on the owner's approval of the drawn screens, 20 December 2026 |  |
| [0424](0424-a-city-with-no-pincode.md) | A person's city, and a place on the waitlist with no pincode | 2026-12-20 | accepted, on the owner's approval of the drawn screens, 20 December 2026 | [0479](0479-told-of-their-own-visit.md) |
| [0425](0425-clients-who-wear-their-own-hair-patch.md) | Clients who wear their own hair patch | 2026-12-20 | accepted, on the owner's approval of the drawings on 20 December 2026 |  |
| [0426](0426-the-marketing-page.md) | The Marketing page, and the site's visits from GA4 | 2026-12-21 | accepted, on the owner's approval of the drawn screens, 20 December 2026 |  |
| [0427](0427-free-and-hand-recorded-custom-orders.md) | Free custom orders, and their payments and refunds recorded by hand | 2026-12-21 | accepted, on the owner's approval of the drawn screens, 21 December 2026 | [0428](0428-where-books-stands-and-why.md) |
| [0428](0428-where-books-stands-and-why.md) | Where Books stands, and why, on payments, receipts and claims | 2026-12-21 | accepted, on the owner's approval of the drawn screens, 21 December 2026 |  |
| [0429](0429-a-clients-own-service-interval.md) | A client's own service interval | 2026-12-21 | accepted, on the owner's approval of the drawings on 20 December 2026 |  |
| [0430](0430-book-from-today.md) | Book from today, with no counts | 2026-12-21 | accepted, on the owner's approval of the drawings on 20 December 2026 |  |
| [0431](0431-add-ons.md) | Add-ons on a service visit, a first fit or a replacement | 2026-12-21 | accepted, on the owner's approval of the drawings on 20 and 21 December 2026 |  |
| [0432](0432-an-advance-on-the-fit.md) | An advance on the fit | 2026-12-21 | accepted, on the owner's approval of the drawn screens, 21 December 2026 |  |
| [0433](0433-a-call-for-whoever-wrote-first.md) | Whoever wrote to us first is called, until they write back | 2026-12-21 | accepted, on the owner's approval of the tech plan for the week of 21 December 2026 and of the |  |
| [0434](0434-task-exits.md) | Each task that leaves the board is recorded, with how and who | 2026-12-21 | accepted |  |
| [0435](0435-whatsapp-templates-in-the-database.md) | WhatsApp's templates are rows, with the code's texts as the way back | 2026-12-22 | accepted | [0442](0442-new-wording-goes-to-whatsapp.md) |
| [0436](0436-flows-as-data.md) | The flows of messages are rows | 2026-12-22 | accepted | [0439](0439-the-flow-engine.md), [0440](0440-flows-move-by-events.md) |
| [0437](0437-locked-flows.md) | What of a flow is locked | 2026-12-22 | accepted | [0439](0439-the-flow-engine.md) |
| [0438](0438-the-buying-screens-by-what-waits.md) | Purchasing, Supply plan, Quality, Usage, Kit templates and Suppliers open on what waits | 2026-12-22 | accepted, on the owner's approval of the drawn screens, 21 December 2026 |  |
| [0439](0439-the-flow-engine.md) | The engine that sends the timed flows | 2026-12-22 | accepted | [0440](0440-flows-move-by-events.md), [0444](0444-ops-change-the-flows.md), [0445](0445-what-starts-a-flow.md), [0449](0449-ops-make-flows.md) |
| [0440](0440-flows-move-by-events.md) | Clients move through a flow as things change | 2026-12-23 | accepted | [0441](0441-calls-in-the-flows.md), [0444](0444-ops-change-the-flows.md) |
| [0441](0441-calls-in-the-flows.md) | Calls in the flows, and versions a release cannot run | 2026-12-23 | accepted | [0443](0443-messages-and-calls-ops-write.md), [0445](0445-what-starts-a-flow.md), [0446](0446-who-may-be-called.md), [0448](0448-messages-and-calls-added-to-a-flow.md), [0449](0449-ops-make-flows.md), [0457](0457-an-agent-for-each-kind-of-call.md), [0461](0461-what-a-call-is-told.md), [0466](0466-a-stop-said-on-a-call.md), [0470](0470-calls-to-us.md) |
| [0442](0442-new-wording-goes-to-whatsapp.md) | A message's new words go to WhatsApp, and the old ones out until it passes them | 2026-12-23 | accepted | [0443](0443-messages-and-calls-ops-write.md) |
| [0443](0443-messages-and-calls-ops-write.md) | Ops write messages and calls of their own, and the server holds each to its consent | 2026-12-23 | accepted | [0444](0444-ops-change-the-flows.md), [0461](0461-what-a-call-is-told.md) |
| [0444](0444-ops-change-the-flows.md) | Ops change the flows | 2026-12-23 | accepted | [0445](0445-what-starts-a-flow.md), [0448](0448-messages-and-calls-added-to-a-flow.md), [0449](0449-ops-make-flows.md) |
| [0445](0445-what-starts-a-flow.md) | What starts a flow, and who it is for | 2026-12-23 | accepted | [0449](0449-ops-make-flows.md) |
| [0446](0446-who-may-be-called.md) | Who our assistant may call | 2026-12-24 | accepted | [0461](0461-what-a-call-is-told.md), [0479](0479-told-of-their-own-visit.md) |
| [0448](0448-messages-and-calls-added-to-a-flow.md) | Ops add a message or a call of their own to a flow | 2026-12-24 | accepted |  |
| [0449](0449-ops-make-flows.md) | Ops make flows of their own | 2026-12-24 | accepted |  |
| [0450](0450-one-design-standard.md) | One design standard | 2026-12-24 | accepted |  |
| [0451](0451-what-to-send-or-order.md) | What to send or order for the visits booked | 2026-12-24 | accepted |  |
| [0453](0453-kinds-of-call.md) | Ops set up the kinds of call, and approve each change | 2026-12-24 | accepted | [0465](0465-calls-reviewed.md), [0480](0480-every-call-as-the-owners-agent.md) |
| [0454](0454-the-call-library.md) | A private library that calls answer from | 2026-12-25 | accepted | [0480](0480-every-call-as-the-owners-agent.md) |
| [0455](0455-the-photo-notice-says-what-they-are-for.md) | The photo notice says what visit photos are for | 2026-12-25 | accepted, on the owner's approval of the words on 24 December 2026 |  |
| [0457](0457-an-agent-for-each-kind-of-call.md) | Each kind of call has an agent of its own, kept in step by our code | 2026-12-25 | accepted | [0472](0472-the-main-line-answered.md), [0480](0480-every-call-as-the-owners-agent.md) |
| [0459](0459-one-page-for-every-part.md) | Every shared part stands on one page, and its picture is compared | 2026-12-25 | accepted |  |
| [0460](0460-the-main-act-in-words.md) | The main act in words, the rest one icon a verb | 2026-12-25 | accepted, on the owner's answer of 23 December 2026: "Words on the main button" |  |
| [0461](0461-what-a-call-is-told.md) | A call is told what its kind picks of its person, and nothing else | 2026-12-25 | accepted |  |
| [0462](0462-one-sheet-one-drawer-one-menu.md) | One sheet, one drawer, one menu | 2026-12-25 | accepted | [0464](0464-one-message-one-question.md) |
| [0463](0463-one-of-each-box.md) | One of each box, tick, dot, switch and count | 2026-12-25 | accepted |  |
| [0464](0464-one-message-one-question.md) | One message, one question, one notice | 2026-12-25 | accepted | [0469](0469-a-second-tap-is-the-firsts.md) |
| [0465](0465-calls-reviewed.md) | Every answered call is scored, reviewed by its team, and counted in its week | 2026-12-26 | accepted |  |
| [0466](0466-a-stop-said-on-a-call.md) | A stop said on a call leaves a booked visit's messages | 2026-12-27 | accepted |  |
| [0467](0467-a-change-is-tried-first.md) | A change to a kind of call is tried before calls go by it | 2026-12-27 | accepted |  |
| [0468](0468-one-calendar-one-of-each-choice.md) | One calendar, one of each choice | 2026-12-27 | accepted |  |
| [0469](0469-a-second-tap-is-the-firsts.md) | A second tap is the first one's | 2026-12-27 | accepted |  |
| [0470](0470-calls-to-us.md) | A call made to us is kept as those we place are | 2026-12-28 | accepted | [0471](0471-what-a-call-to-us-comes-to.md) |
| [0471](0471-what-a-call-to-us-comes-to.md) | What was asked for on a call to us is left to somebody who sees it | 2026-12-28 | accepted | [0480](0480-every-call-as-the-owners-agent.md) |
| [0472](0472-the-main-line-answered.md) | The assistant answers a number ops set, and passes a caller to Care | 2026-12-28 | accepted | [0473](0473-free-times-on-a-call.md) |
| [0473](0473-free-times-on-a-call.md) | A call can be offered the free times for a demo | 2026-12-28 | accepted | [0481](0481-an-agent-books-and-moves.md) |
| [0474](0474-one-undo-at-a-time.md) | One Undo at a time | 2026-12-28 | accepted |  |
| [0475](0475-a-demo-booked-on-a-call.md) | A demo booked on a call | 2026-12-28 | accepted |  |
| [0476](0476-a-visit-moved-on-a-call.md) | A visit moved on a call | 2026-12-28 | accepted |  |
| [0477](0477-a-value-changes-in-a-step-with-undo.md) | A value changes in a step, with Undo | 2026-12-28 | accepted |  |
| [0478](0478-what-is-taken-off-is-put-back.md) | What is taken off is put back by Undo | 2026-12-29 | accepted |  |
| [0479](0479-told-of-their-own-visit.md) | A client is told about their own visit unless they have said no | 2026-12-29 | accepted, on the owner's ruling of 29 December 2026 |  |
| [0480](0480-every-call-as-the-owners-agent.md) | Every call speaks as the owner's own agent does | 2026-12-30 | accepted | [0481](0481-an-agent-books-and-moves.md) |
| [0481](0481-an-agent-books-and-moves.md) | An agent books and moves a visit by tools of its own | 2026-12-30 | accepted |  |
| [0482](0482-pay-goes-by-the-payslip.md) | Pay goes by what the payslip says | 2027-01-03 | accepted |  |
