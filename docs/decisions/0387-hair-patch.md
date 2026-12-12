# 0387. "Hair patch", everywhere a person reads it

- Status: accepted, on the owner's yes of 13 December 2026
- Date: 2026-12-13
- Topic: The site
- Amends [0103](0103-the-home-pages-first-copy-round.md) and [0325](0325-search-pages-and-opening-hours.md): the product
  is a "hair patch", where both ruled "hair system", never "hair patch"
- Amends [0351](0351-a-campaign-links-landing.md), [0373](0373-the-hair-system-pages.md) and
  [0386](0386-the-sites-header-menu-and-footer.md): the range's and the four's addresses, and the header's and the
  footer's words for them

## Context

Every screen, message and legal page called the product a "hair system". On 13 December 2026 the owner asked for "hair
patch" in its place everywhere, the terms, the privacy policy and the aftercare policy included, knowing that each
client agrees to the terms again at their next booking.

## Decision

1. **What a person reads says "hair patch"**, always both words, "hair patches" for more than one and "हेयर पैच" in
   Hindi: the site, the client app, the technician app, the console, WhatsApp's messages, menu and forms, alerts, the
   copy of a client's data, and the names clients and Finance read on a payment.
2. **The code keeps `hair system`**: names, file names, database columns, API paths and their descriptions, and comments.
   A rename there changes nothing anyone reads, and would touch every table and endpoint that names one.
3. **The record is not rewritten.** Invoices, messages sent, the activity already written, earlier records here and the
   versions of the terms already agreed to keep the words they had.
4. **The site's addresses follow.** `/hair-systems` and its four pages are `/hair-patches`, and the seven guides that
   said `hair-system` say `hair-patch`. The site's Worker sends each old address on for good (301), with its query, so a
   search result, an ad or a message already sent still lands. The client app's `/hair-system` and `/hair-systems` are
   `/hair-patch` and `/hair-patches`, and the old ones open the new.
5. **The legal pages are new versions:** terms 1.03, privacy 1.04, aftercare 1.01. Nothing in them changes but the words.
6. **WhatsApp's approved texts are new templates**, since an approved one cannot change: `one_visit_booked_v3` and `_v4`,
   `visit_fitted_code_v4` and `recall_notice_v2`, with `one_visit_booked_v4` in Hindi too. WhatsApp approved all five on
   13 December, before this is released, so no message waits. The questions' form is published again for the same reason.

## Consequences

- Both the old and the new address stay on the Worker's list (`scripts/lib/site-worker-pages.ts`), and a campaign link's
  answer may name either, as the site and the API are released apart.
- "Compared hair patches" counts the app's page at either address. It is the same action in PostHog, renamed there
  before `scripts/ops/usage-actions.ts` is next run, so a cohort that reads it goes on reading it.
- Words ops wrote themselves, such as a job sheet's checklist, are theirs to change in the console.
- Tests: `test/worker/site/site-worker-moved.test.ts`, `test/node/architecture/client-glossary.test.ts`,
  `test/node/front-ends/app-route.test.ts`, `test/node/site/site-content.test.ts`.
