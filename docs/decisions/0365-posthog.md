# 0365. PostHog measures the site and the client app

- Status: accepted, on the owner's rulings of 6 December 2026
- Date: 2026-12-06
- Topic: Platform

## Context

The owner wants to know how the website and the client app are used, and to let Care and Growth build cohorts from
what clients do, which the console acts on: their members shown on a client's page (PR 2), and a WhatsApp template
sent to a cohort's consented members with the rest on a call list (PR 3). GA4 counts the site's funnel for ads
([ADR 0288](0288-attribution-and-conversions.md)); it cannot say what one client did in the app, record a visit, or
hold a cohort the API can read.

The owner ruled: PostHog, for the site and the client app alone; recordings on, masked; cohorts built in PostHog's
builder from a named list of actions; the free plan, with no card; and no project for staging. The design is
`docs/posthog/DESIGN.md`, its spike `docs/posthog/SPIKE.md`, and its plan `docs/posthog/PLAN.md`.

## Decision

1. **One project, in PostHog's EU region** (`384810`). Its token is public (`packages/web-kit/usage-ids.ts`). Local
   runs and staging load the library with a token that names no project, and their forwarder answers for PostHog
   itself, so nothing they do reaches production's numbers.
2. **The library is bundled into our own code**, in two chunks loaded after the page settles (five seconds after
   load, then the first idle moment): the library, and the recorder only for a recorded tab. Each has its own size
   limit, its measured size plus a tenth (`USAGE_CHUNKS`). The app's service worker does not keep them: nothing is
   measured offline. A recorder that has not arrived in ten seconds leaves the tab
   measured and unrecorded. On the site, the page's
   first view is told a second after the load, from a small chunk of its own, as most visitors an ad brings leave
   before PostHog has started (14 December 2026).
3. **Its calls go through our own hosts**, under `/api/usage/…` on maneman.in and app.maneman.in, to PostHog's EU
   hosts: four paths alone (`USAGE_PATHS`, `src/config/usage.ts`), cookies dropped, the visitor's address passed on
   so PostHog can place the visit by city, with the project set to discard IP addresses, and a rate limit for each
   address. No host is added to any surface's content security policy.
4. **Addresses are cleaned before they leave the browser** (`packages/web-kit/usage-address.ts`): no fragment, an
   invite is `/r/` and a visit `/visits/:id`, and only campaign tags are kept of the query. An invite page's title is
   dropped. PostHog never starts on a payment link's page or on /stop.
5. **A person is known by a pseudonymous key**, the same HMAC of our person ID the warehouse uses
   ([ADR 0146](0146-the-nightly-analytics-copy.md)), kept in `usage_keys` so the API goes from key to person. The
   API hands it out **only once the number is proved** with a WhatsApp code (the try-on's claim, a booking with a
   proved number) or in a signed-in session (`/api/me`): a form that takes any number never does, so nobody joins a
   stranger's person by typing their number. Anonymous visitors make no person. The milestones of our own records (9)
   go under it from a client's first booking, however it was made, a booking Care made included, without handing it
   to any browser.
6. **Recordings, masked, for half of the sessions over two seconds.** The site masks every field and every element
   that echoes what the visitor gave (one shared class, `NOT_RECORDED`), and blanks their photos and the try-on's
   canvas; an invite page masks every word. The app masks all text and every field, and blanks every picture. Console
   and network capture are off. E2E runs through /book, the try-on, an invite and the app's fit quote decode what was
   sent and fail on any test name, number, address or pincode.
7. **Named actions** (`src/config/usage-actions.ts`), 45 of them, each an event we send on purpose or a page opened,
   under a plain name. A script writes them, and the project's capture settings, into PostHog
   (`scripts/ops/usage-actions.ts`); a test holds every event the site, the app and the API send to an action.
8. **Facts about each client**, never a name or number: city, stage, standing, the channel that brought them, package,
   the two WhatsApp consents, and the month they became a lead. Sent with each milestone and by a nightly pass for
   those whose facts changed.
9. **Milestones from our own records** (consultation booked and done, fit booked and done, first fit and service
   paid, refunded, visit missed, issue raised) go through an outbox, `usage_events`, written beside the write that
   brings them about and sent every five minutes, as the conversions are: retried, held for an hour with one alert
   when PostHog refuses the token, and skipped when recorded more than a week late. Never for a test record, an
   erased client, one who stopped sharing, or one who turned measurement off.
10. **Consent.** On the site PostHog follows the cookie bar: it starts unless the visitor declined, and a Decline
    stops it at once. In the app a line in Profile › Privacy and messages, "Help improve the app", is on unless
    turned off, and kept in its own append-only table, `usage_choices`, as it is not a consent. Off stops PostHog in
    the app, stops the milestones and the facts, hands the client no key anywhere, and deletes what PostHog holds of
    them. A milestone of a client who declined cookies on the site still goes: it is our own record, under the key.
11. **Forgetting.** Erasing a client, or their turning measurement off, marks their key to be forgotten (triggers in
    migration 0258); a job every fifteen minutes asks PostHog's API to delete their person, events and recordings,
    with the Worker's own narrow key (`POSTHOG_API_KEY`), never the all-scope setup key. Erasure never waits on
    PostHog. A client who turns measurement back on before the job runs is not forgotten.
12. **The privacy policy, 1.03**, names PostHog among the providers and says what it measures, what a recording
    hides, what it is told of a client, and how to stop it.

## Consequences

- The free plan's 5,000 recordings a month is held by the share of tabs the site and the app record
  (`recordingRate`, `packages/web-kit/usage-ids.ts`); the project records every tab they pick, so the sample is taken
  once.
- Staging shows nothing in PostHog. The site's and the app's code is proved locally and on staging against the
  stand-in, and production is checked by hand after its release ([go-live](../go-live.md), "PostHog").
- Until `POSTHOG_API_KEY` is set on production, forgetting waits, and ops are told once.
- Cohorts in the console (PR 2) and messages to a cohort (PR 3) build on this, each under its own decision.
