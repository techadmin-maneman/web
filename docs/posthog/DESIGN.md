# PostHog: how people use the site and the client app, and cohorts the console acts on

Design, 6 December 2026. Not built. **Approved by the owner on 6 December 2026** ("go with your recommendations"),
the calls in section 9 included. The owner's answers are marked **(owner)**; everything else is a call made in this
design, listed in section 9.

## 1. Why

The owner's words: "I want to understand how people are using the website and customer app. I want to be able to
form behavioural cohorts as defined by the Care and Growth teams so that they can interact with them differently and
target their pain points more accurately."

Success looks like this. Growth builds a cohort such as "made a try-on look twice in 30 days, never booked" in
PostHog. The next morning the console lists its people. A Care agent opening one of them sees the cohort, what the
person did lately on the site and app, and a link to watch their last visit. Growth can send the cohort's consenting
members an approved WhatsApp message and see in PostHog whether it moved them.

## 2. Goals, non-goals, anti-goals

Goals:

1. PostHog on **maneman.in and the client app (app.maneman.in)** **(owner)**: page views, named actions, clicks,
   and session recordings **(owner: on, masked)**.
2. A list of **named actions in the teams' own words** that Care and Growth pick from to build cohorts in
   **PostHog's own cohort builder** **(owner)**.
3. **Facts about each client from our records** (city, stage, channel, hair system, consents) and **milestones that
   happen off the page** (consultation booked and done, fit paid, refund) sent by the API, so cohorts can mix
   behaviour with who the person is and where they are with us.
4. **Cohorts acted on in the console** **(owner)**: a Cohorts page under Growth; on a client's page and beside their
   Care chat, their cohorts, their recent actions and links to PostHog **(owner: this split)**.
5. **Message a cohort** **(owner: keep PR 3)**: send an approved WhatsApp template to the members who hold the
   consent; list the rest for Care to call.

Non-goals (not in these three PRs; each can come later as its own request):

- The technician app and the console are not measured.
- PostHog feature flags, experiments, surveys, error tracking (Sentry stays), web push.
- Building cohorts in the console. Cohorts are built and edited only in PostHog.
- Messaging or advertising to anonymous visitors. A cohort member is actionable only once identified.
- Sending cohorts to Meta or Google audiences (option 3 of the 6 December conversation; later if Growth asks).
- Replacing GA4, the Meta Pixel or the Zoho dashboards. They stay as they are.

Anti-goals (would make this a failure even if it works):

- **An address, pincode, photo, invite code or stop token reaching PostHog**, in an event, a property, a page address
  or a recording; or a name or number in anything but the one property our own server sets
  ([ADR 0390](../decisions/0390-a-clients-name-and-number-in-posthog.md)).
- The site or app getting slower on a phone: the first view's budgets (site 60 KB home page, app 200 KB first load,
  Lighthouse) must not move.
- A visitor who declined cookies still being measured on the site.
- A cohort message reaching someone without the consent, someone erased, a test record, or someone who asked us to
  stop.
- Care or Growth having to learn event names like `consult_booked`: they pick from plain names.

## 3. Constraints found in the code

- **Site security.** The site's policy (`site/src/lib/static-files.ts:88`) requires Trusted Types for scripts
  (`require-trusted-types-for 'script'`), and `packages/web-kit/trusted-scripts.ts` lets a script load only from the
  page's own origin or `SCRIPT_ORIGINS`. PostHog's pasted snippet cannot run.
- **Budgets.** Site home page 60 KB gzipped of script, measured in `e2e/launch.e2e.ts:9` after scrolling the whole
  page; client app 200 KB gzipped first load (`scripts/lib/spa-build.ts:49`, build fails over it).
- **No identity in the browser.** The site never learns a person's ID: `/api/lead` answers with nothing,
  `/api/tryon/claim` returns a `lead_id` nobody reads. The app's `/api/me` has no ID and no city.
- **Consent.** The site's cookie bar (`site/src/components/ConsentBar.astro`) keeps `mm-ad-consent` in localStorage;
  `answerConsent` (`site/src/lib/analytics.ts:138`) switches the tags off on Decline. The app has no analytics
  switch: Profile › Privacy lists photo and WhatsApp purposes only (`src/policy/consents.ts:7`).
- **Who never goes out.** `people.test_record`, `people.erased_at` and `person_attribution.sharing_stopped_at`, as the
  conversions sender skips them (`src/domain/attribution/conversion-sends.ts:305`).
- **Marketing WhatsApp needs `whatsapp_launches` consent** (ADR 0359), which few clients hold today.
- **PostHog itself.** No India region (US or EU). Free plan: one project; pay-as-you-go: six, sharing one free
  allowance, no per-seat charge. Dynamic cohorts are recalculated once every 24 hours; real-time cohorts are in beta
  and cannot use actions or sequences. No web option masks images in recordings: an element must carry
  `ph-no-capture` to be blanked. No documented "persons in a cohort" endpoint: the query API
  (`POST /api/projects/:id/query/`, 2,400 an hour per key) is the way. Person deletion can delete recordings.

## 4. Approaches considered

1. **PostHog Cloud (EU), PostHog's browser library bundled into our own code, our own small sender on the server.**
   Chosen. The library is the only way to get recordings and click capture; bundling it from npm means nothing
   loads from another host at run time, Renovate keeps it current, and the browser security rules stay as they are.
   The server sender follows the conversions pattern the team already knows.
2. **Self-hosted PostHog** (OMEN box or a server in India). Keeps data in India, but needs ClickHouse, Kafka and more,
   is not supported by PostHog for production, and the box's uptime is not production's. Dropped.
3. **No library, our own sender in the browser too** (as Sentry is done). No recordings, no click capture; we would
   rebuild half of PostHog. Dropped.
4. **PostHog's script loaded from its own host through a proxy** (its usual setup). Works, but adds a host to
   `SCRIPT_ORIGINS`, loads code we have not reviewed, and changes version without a PR. Dropped for option 1.

## 5. Design

### 5.1 Accounts and environments

- One PostHog organisation, **EU region**, owned by tech@maneman.in: "Mane Man", with **one project, production's
  alone** (ID 384810, token `phc_t573Jn6kWt9jKXEGVgwzWSSvG4j4EU2LnEbyfLVHn8ZY`). **Free plan, no card, no staging
  project (owner, 6 December 2026).**
- **Staging, local and e2e send nothing to PostHog.** They load the library with a placeholder token, so the real code
  runs and is tested there, and the API's PostHog provider and forwarder are the stub, which sends nothing on, as
  staging keeps no Meta Pixel: staging never feeds production's streams
  (`site/src/lib/analytics-ids.ts`). Real PostHog is checked from the development PC (read-only, for the cohort
  sync) and once after each release the owner approves (section 7).
- **The free plan's limits are hard**: 1 million events and 5,000 web recordings a month, and PostHog drops what comes
  after. Recordings carry a sample rate, a setting, chosen so launch volumes stay well inside 5,000; autocapture stays
  limited as 5.2 says.
- The personal key in the git-ignored `.env.posthog` has every scope and no project limit: it is for setup from the
  development PC only and never becomes a Worker secret.
- Care and Growth people get PostHog logins (no seat charge). PostHog has no city scoping: anyone with a login sees
  every city's data: the recordings masked, and each client by name and number.
- The project token (`phc_…`) is public and goes in code per environment, as the GA4 IDs do
  (`site/src/lib/analytics-ids.ts`), plus an app equivalent. The Worker's own personal API key, made for it alone,
  scoped to the one project, with `query:read`, `cohort:read` and `person:write` (for deletion) only, is a Worker
  secret, `POSTHOG_API_KEY`, declared in `.dev.vars.example`.

### 5.2 Loading in the browser

- **One shared module in `packages/web-kit`** that both the site and the app use: start, identify, capture, reset,
  opt out. The site and app each keep a typed list of their events, as `site/src/lib/analytics.ts` types its own;
  the types allow no name, number, address, pincode, photo or code.
- `posthog-js` from npm, in the build that carries the recorder and **loads nothing at run time**
  (`module.full.no-external` or the smallest equivalent; the PR 1 spike measures and picks it).
- **Loaded once the page has settled** (5 s after the load event, then on idle), as its own chunk from our own origin:
  begun at the first idle moment, its parse, start and first recorded copy of the page were 180–230 ms of Lighthouse's
  blocking time on a slowed phone (Task 5).
  **Budgets (owner):** the site's 60 KB home page check keeps measuring our code, and the PostHog chunk gets its own
  limit, its measured size plus 10%, so an update that grows it fails the check. In the app, the chunk is **left out
  of what the service worker keeps for offline**: the 200 KB first load and the 260 KB offline ceiling (ADR 0284)
  are unchanged, and ADR 0284 gains a line saying the analytics chunk is not kept. Nothing is measured offline.
- **The site tells the page's first view sooner** (14 December 2026), a second after the load, from a small chunk of its
  own (`packages/web-kit/usage-first-view.ts`), as most visitors an ad brings have left before PostHog starts. The event
  is PostHog's own `$pageview`, marked `told_before_library`. The visitor, their session and the ad that brought them
  are kept where PostHog keeps them, so it goes on from them, as the next page does, and leaves out its own first view.
  One that does not arrive is sent again, the same event, for about a minute and a half. The app, whose visitors are
  clients, waits for PostHog as before.
- **Traffic goes through our own domain**: a neutral path on maneman.in and app.maneman.in forwards PostHog's
  ingestion calls to `eu.i.posthog.com`, sets `X-Forwarded-For` from `CF-Connecting-IP` for city-level location, and
  strips cookies. The path name is the builder's (not "posthog", not "ingest"). No CSP host is added.
- **Page addresses** are cleaned before sending, by the same rules as `reportedAddress` in `analytics.ts`: no
  fragment, no invite code in `/r/…`, query keys limited to the campaign tags. PostHog does not load on `/stop`.
- **Clicks.** Autocapture on for clicks, rage clicks and dead clicks, with element text and attributes masked
  (`mask_all_text`, `mask_all_element_attributes`). Named actions never depend on autocapture, so a changed label
  never breaks a cohort.
- **Anonymous visitors** create no person profile (`person_profiles: 'identified_only'`); their events still count
  in funnels and paths.

### 5.3 Identity

- A person's PostHog ID is a **pseudonymous key**: HMAC of our person ID, as the warehouse's client key
  (`src/domain/analytics/client-key.ts`, ADR 0146), so PostHog and the Zoho dashboards share one key. It needs its
  secret in staging too; the API must be able to go from key back to person without recomputing every key (a lookup
  table written when a key is first handed out is the expected way; the builder decides).
- The API returns the key **only where the number has been proved** with a WhatsApp code, or in a signed-in session:
  - the site: `/api/number-code/verify`, on /book and a city page's hero, which keep the person before their code;
    `/api/tryon/claim`; a booking (`/api/consultation`, `/api/r/{code}/consultation`) that carries a valid
    `number_code_id`; and the new /book's proved step (`/api/lead/served`) once that branch lands;
  - the app: `/api/me`.
- **Never from `/api/lead`, the waitlist or a booking without a proved number.** Those forms take any number
  (`src/routes/public/lead.ts`, `src/domain/booking/form-person.ts`), so a key handed out there would let anyone who
  types a stranger's number join the stranger's PostHog person, cohorts and recordings. Such visitors stay anonymous
  until they prove the number or open the app. (My call: a security rule, not a choice.)
- No dependency on the unmerged /book branch: PR 1 wires every proved point that exists on main, and whichever of
  the two merges second wires /book's.
- The browser calls identify with it, which joins the person's earlier anonymous visits on that browser. The app
  calls reset on sign-out.
- A test record gets no key and the browser stops capturing. Staff are excluded the same way where they sign in as
  a test client.

### 5.4 What is measured

**Named actions**, the list Care and Growth pick from. Each is an event we send on purpose, named in code in
snake case and shown in PostHog by its plain name. Starting list (the builder completes it from the flows and the
owner confirms the plain names):

| Where       | Plain name                                                                    |
| ----------- | ----------------------------------------------------------------------------- |
| Site        | Opened the home page, a city page, a guide; Watched the hero film             |
| Site        | Started a try-on; Uploaded a photo; Made a try-on look; Try-on failed         |
| Site        | Started booking; Gave name and number; Entered a pincode; Area not served     |
| Site        | Picked a consultation time; Booked a consultation; Joined the waitlist        |
| Site        | Opened an invite link; Tapped WhatsApp; Tapped call                           |
| Site        | Opened a payment link; Paid by link                                           |
| App         | Opened the app; Opened a visit; Rescheduled; Cancelled a visit                |
| App         | Compared hair patches; Opened the fit quote; Approved the fit; Started paying |
| App         | Paid in the app; Payment failed                                               |
| App         | Opened photos; Opened before and after; Opened rewards; Shared an invite      |
| App         | Raised an issue; Opened an alert; Changed a privacy choice                    |
| Server      | Consultation booked; Consultation done; Fit booked; Fit done                  |
| Server      | First fit paid; Service paid; Refunded; Visit missed; Issue raised            |
| Server, PR3 | Sent a cohort message                                                         |

The actions are written in one file in the repo and **created in each PostHog project by a script** through
PostHog's API, so they are reviewed in a PR and the same in staging and production. Raw autocapture events stay
available but are not what the teams are taught to pick.

**Facts about each client** (person properties), from our records, never an address: their name and number in `name`,
as PostHog's search of people reads that and no other property of ours (ADR 0390); city, stage
(`src/domain/clients/client-stage.ts`), standing (active, lapsed, lost: `src/policy/client-standing.ts`), the
channel that brought them (`person_attribution.attributed_channel`), hair system package, whether they hold
`whatsapp_launches` and `whatsapp_visits`, and the month they became a lead. Sent with each server event, within five
minutes of a client's key being made, and by a nightly pass for clients whose facts changed. A lead who declined
cookies and has not booked is left out.

**Server milestones** go through an **outbox like `conversions`** (`migrations/0227_attribution.sql`): a row written
beside the write that causes it (the places `conversionUpkeep` is spread, plus refunds, visit completion and issue
raising), sent in batches by a cron job every 5 minutes through `vendorFetch` (new vendor `posthog`), retried on the
conversions' waits, never holding up a booking or a webhook. Skipped for test records, erased clients, clients who
asked us to stop sharing, and leads who declined cookies and have not booked (5.6).

### 5.5 Recordings

- On for a sample of sessions on the site and in the app, the rate a setting chosen to stay inside the free 5,000 a
  month (5.1).
- **The app masks all text and every input**, and every photo is blanked: the app's screens are about the person.
  Layout, taps, scrolls and which screen still show.
- **The site masks every input**, blanks every photo the visitor gave (try-on upload and looks), and masks every
  element that echoes what the visitor gave (marked by one shared class). Our own copy and images stay visible.
  On an invite page (`/r/…`) the referrer's first name is masked too, and the invite code never appears.
- **An element the shared class marks is one empty box:** what is pressed or typed in it is never sent, nor where the
  pointer was over it, which would say what was chosen (`packages/web-kit/usage-address.ts`).
- Network and console capture off.
- **Enforced by tests**, not by care: every image component in `packages/ui` and the site carries the blanking
  class, and an e2e run through /book, the try-on and the app's main screens decodes the recording payloads sent to
  the forwarding path and fails if any test name, number, address or pincode appears.

### 5.6 Consent and privacy

- **Site:** PostHog follows the cookie bar. It starts unless the visitor has declined; a Decline stops capture and
  recording at once (`opt_out_capturing`) and it never starts on a later page.
- **App:** a new line in Profile › Privacy, on unless turned off, for usage measurement and screen recordings, kept in
  its own append-only table rather than as a consent (it is on by default, so it is not one). A browser that linked
  the client on the site asks the API whether the key is still measured before PostHog starts, and goes anonymous if
  not. Off
  stops PostHog for that client in the app, stops their server events, **deletes what PostHog already holds of them**
  (the erasure job below, as India's data protection law expects on withdrawal), and the API hands them no key
  anywhere, the site included, until they turn it back on. The copy goes to the owner.
- **Server milestones** for a person who declined cookies on the site still go once they have booked: they are our own
  records, not cookies. Before that PostHog is told nothing of them
  ([ADR 0390](../decisions/0390-a-clients-name-and-number-in-posthog.md)).
- **Erasure:** erasing a client deletes their PostHog person, events and recordings through the API (an outbox job,
  so an unreachable PostHog never blocks the erasure).
- **Privacy policy:** name PostHog among the providers, say visits are recorded with what is typed hidden, and say
  how to turn it off. `LEGAL_VERSIONS.privacy` 1.01 → 1.02 with the page's number
  (`src/config/legal-versions.ts`, `site/src/content/site/privacy-policy.ts`). Wording to the owner first.

### 5.7 Cohorts in the console (PR 2)

As built in PR 2, the decision is [ADR 0366](../decisions/0366-posthog-cohorts-in-the-console.md). Since 13 December
2026 these stand beneath our own cohorts of the people who have not booked yet, read from our records and not from
PostHog, and only while one is marked ([ADR 0391](../decisions/0391-cohorts-before-a-booking.md)).

- Care and Growth build cohorts in PostHog and **put `[console]` in a cohort's description** to bring it in
  (PostHog's API gives no tags).
- **An hourly job** lists the marked cohorts and asks PostHog, through the query API, for the keys of each one it has
  calculated again since, maps keys to people, and writes the cohort and its membership to D1, keeping when each
  person joined and left. The first job is proved against a real PostHog cohort at the start of PR 2.
- **Growth › Cohorts**: each cohort with its count and how many joined today; open one for its people (name, city,
  stage, joined, reached on WhatsApp, by a call, or not to be contacted). Filtered to the reader's places as every
  client list is (`clientInReach`).
- **A client's page**: the cohorts they are in, their last 10 named actions (asked of PostHog when the page opens,
  cached a few minutes), each with its recording, and a link to their PostHog person. **Their Care chat**: their
  cohorts and newest action, with its recording and their PostHog person.
- Who sees it follows the roles (`src/policy/roles.ts`): Growth manages; Care agents and managers read; city and
  zone managers read within their places. New routes go in `ROUTE_NEEDS` (`src/policy/console-routes.ts`).
- **Design boards first**, in the console's design language, approved by the owner before PR 2 is built.

### 5.8 Messaging a cohort (PR 3)

- On a cohort, Growth presses **Send WhatsApp message**, picks one of the **cohort templates** (marketing templates
  the owner words and WhatsApp approves, listed in `src/config/message-templates.ts` and `approved-templates.ts`),
  sees "4 of 12 will get it; 8 to call" and confirms.
- It goes only to members who hold `whatsapp_launches`, are not erased, not test records and have not asked us to
  stop, through the existing queue at the paced line's pace (`src/domain/messages/paced-line.ts`),
  each with its stop link.
- **One message per person per cohort template** within a settable gap, so nobody is messaged twice for one cohort.
- **The call list (owner):** every member we can contact who did not get the message, leaving out anyone who replied
  STOP or withdrew any WhatsApp consent, anyone marked not to be contacted, erased clients and test records. Those
  who asked us to stop sharing with Google and Meta stay on it: that is about ads, not calls. The list says the call
  is about the person's own visit, quote or problem, never a sales pitch (India's telemarketing rules, TRAI).
- Each send is an Activity entry and a PostHog event ("Cohort message sent"), so Growth can see whether the message
  moved the cohort.

## 6. Phases

| PR  | Holds                                                                                                                                                                                                                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Spike first (bundle size, Trusted Types, recording payload decoding); PostHog on site and app; identity; named actions and the script that creates them; person facts; server milestones outbox; recordings and their masking tests; the app's privacy line; privacy policy 1.02; erasure; its ADR; docs. |
| 2   | Cohort sync, migration, Growth › Cohorts, the client page and Care chat panels, links out; boards first; its ADR.                                                                                                                                                                                         |
| 3   | Cohort templates, send with consent and gap, call list, Activity and PostHog event; its ADR.                                                                                                                                                                                                              |

ADR numbers are the next free ones when each PR is written (0362 is already taken by the /book branch).

**If the spike fails.** If PostHog's library or recorder needs anything the site's security rules forbid (Trusted
Types, styles, script origins), the build stops and the owner gets the exact, narrowest change proposed before
anything further is built. Nothing is loosened silently.

Each PR goes through the three reviewers before its push, and reaches production only on the owner's go for that
release.

## 7. How each phase is checked

- Unit and worker tests: the event types allow no personal field; the outbox's skip rules; the key and its lookup;
  the sender against a stub; the sync against recorded PostHog answers; the send's consent, gap and pace.
- e2e: events read from the in-memory stub on each named action; Decline stops capture; the recording payload check
  in 5.5; budgets unchanged.
- Staging: the changed screens work with PostHog's stub in place. Screenshots at 360 and 390 px for every changed
  screen, the app's at 130% text.
- PR 2's cohort sync is proved first against a real cohort in the production project, read-only from the development
  PC.
- After each release the owner approves, one supervised production check: an anonymous visit on maneman.in, its
  events arrive and its recording replays masked, and that visit is then deleted from PostHog.

## 8. Left to the builder

The proxy path name and forwarder's home; the exact npm build; the idle trigger; the key lookup's shape; the
outbox's table and columns; the complete action list from the flows; the nightly facts pass; cache times; the sync's
hour; the send gap's default; how the PostHog actions script authenticates.

## 9. Calls made in this design, for the owner to check

1. EU region, not US.
2. One PostHog project, production's, on the free plan (owner); staging sends nothing; recordings sampled to stay
   inside the free allowance.
3. PostHog's library bundled into our code from npm, not loaded from PostHog's servers.
4. Loaded after the page draws; the site's 60 KB check gets a separate limit for PostHog's chunk instead of
   counting it.
5. The PostHog ID is the same pseudonymous key the warehouse uses.
6. Autocapture on, with its text masked; named actions sent on purpose.
7. App recordings mask all text; site recordings mask inputs and anything the visitor gave.
8. A new on-unless-turned-off line in the app's Profile › Privacy.
9. A Decline on the site stops PostHog in that browser, but that person's server milestones still go once they have
   booked (ADR 0390).
10. Clients who asked us to stop sharing get no server events, though PostHog works for us rather than for ads.
11. Care and Growth logins in PostHog see every city; the console keeps its city limits.
12. Cohorts reach the console within the hour of PostHog's own recalculation.
13. A cohort member gets at most one message per cohort template within a settable gap.

## 10. Owed by the owner before or during the build

- Organisation and project: done (6 December). Still owed: inviting Care and Growth, before PR 2 is released.
- Before PR 1 is released (its deletions need it): the Worker's narrow personal key (5.1), project 384810 only, with
  `query:read`, `cohort:read` and `person:write`, put in `.env.posthog` as `POSTHOG_WORKER_KEY` beside the setup key.
- Approve the privacy policy wording and the app's privacy line.
- Confirm the plain names of the actions.
- PR 3: the words of the first cohort templates, and submitting them to WhatsApp.
