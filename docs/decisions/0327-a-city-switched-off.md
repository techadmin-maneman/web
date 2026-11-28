# 0327. A city switched off

- Status: accepted
- Date: 2026-11-26
- Topic: The ops console
- Amends [0326](0326-one-page-per-city.md): the footer leaves out a city switched off on every page, not only on
  the home page, `/areas` and the cities' own

## Context

A city has two switches in Admin › Cities: served, whether we go there, and offered, whether it is offered at all
(ADR 0198). Neither touched its pincodes. On 26 November 2026 the owner switched Noida off and found its pincodes
still served in Areas, and the site still naming it: the cities the site names are those with a pincode served
(ADR 0325), and staging then had Mumbai switched off with five pincodes served, named on the site as served. The
footer's list of cities, the business's service area for search engines and the sitemap are written as the site is
built, and staging rebuilt only for new words or visit lengths. The owner ruled the same day: switching a city off
stops every pincode in it, asking first what that leaves booked; switching it on again serves none of them; and the
site follows by itself.

## Decision

1. **A city switched off, not served or not offered, stops every pincode served in it**, each audited and keeping the
   day it was launched, as a stop in Areas does, and as it goes from on to off cancels its launches still scheduled.
   The console asks first, as Areas does before stopping pincodes: how many it stops, the visits booked there that
   stay booked, the launches it cancels, and that switching it on again serves none; where it may not count them, it
   asks without the counts. A city already off whose pincodes are still served, as Mumbai's were, is asked about those
   alone, and a change to it cancels no launch: a launch scheduled for a city off is how ops serve it again. A city
   that holds every pincode served cannot be switched off (`no_service_area`), as Areas refuses to serve none.
2. **Switched on again, it serves nothing** until ops serve its pincodes in Areas, with a launch day if they wish.
   Serving a pincode, from Areas, from its waitlist or by a launch on its day, switches its city on, served and
   offered, and each of them says so before it does.
3. **The site names no city switched off**, whatever its pincodes say: the cities served are those with a pincode
   served in a city not switched off.
4. **The site follows by itself.** The site's Worker leaves a city switched off out of the footer of every page it
   answers at once, the guides' list now among them. Staging's site rebuilds when the cities served change, as for new
   words, and when Customer Care's hours do, which it gives as the business's opening hours, so its city pages,
   sitemap, service area and hours follow within about half an hour. Production's does the same once the owner
   switches production on.

## Consequences

- The switch-off is `src/domain/clients/city-off.ts`, beside the service area and the launches it changes.
- Every page but the flows asks mm-api for the cities served, kept a minute, as the home page did; a page the Worker
  rewrites goes without the file's validators.
- The page not found is the assets' own answer, not the Worker's: its footer keeps a city switched off until the next
  build.
- Tests: `test/worker/ops/city-off.test.ts`, `test/worker/site/site-worker-cities.test.ts`, `e2e/ops/cities.e2e.ts`.
