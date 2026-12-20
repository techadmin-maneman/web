# Tracking: events, campaign tags and campaign links

How a client's first visit, lead, consultation and payments are put down to the channel that brought them, and what
Google and Meta are told. The decisions are [ADR 0288](decisions/0288-attribution-and-conversions.md) and, for the
try-on, [ADR 0362](decisions/0362-tryon-look-shared.md); this page is the working reference. For marketing the only
leads are a booking and a call; a try-on is a retargeting signal, never a lead.

## The events

Each event has one `event_id`. Where a browser copy and a server copy are both sent, they carry the same ID, so Meta
counts the two once.

| Event                                                              | Fired from                                                                                                                                          | Goes to                                                                                                 |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `page_view`                                                        | the browser, every page                                                                                                                             | GA4                                                                                                     |
| `try_on_started`, `_gate_shown`, `try_on_claimed`, `try_on_failed` | the browser, each step of the try-on, and a step that failed                                                                                        | GA4 alone, for the funnel: none is a lead or a conversion (ADR 0362)                                    |
| `tryon_look_shared`                                                | the server, WhatsApp's first receipt for the try-on's look                                                                                          | Meta Conversions API as `TryOnLookShared` (custom); GA4 by the Measurement Protocol. Retargeting only   |
| `whatsapp_click`                                                   | the browser, any link to our WhatsApp                                                                                                               | GA4; Meta Pixel as `Contact`                                                                            |
| `call_click`                                                       | the browser, any `tel:` link                                                                                                                        | GA4 (a key event); Google Ads, imported from GA4 (primary); Meta Pixel as `Contact`                     |
| `generate_lead` (`lead_submit`)                                    | the browser, /book's Book for a proved number in a pincode we serve, once the API says that press counted the lead (ADR 0363); the server, its lead | GA4 (a key event); Google Ads, imported from GA4 (secondary); Meta Pixel and Conversions API as `Lead`  |
| `consult_booked`                                                   | the server, a client's first consultation booked                                                                                                    | Meta Conversions API as `Schedule` (`LeadSubmitted` for a chat ad's client); Google Ads (Data Manager)  |
| `consult_done`                                                     | the server, a client's first consultation done                                                                                                      | Meta Conversions API as `ConsultationDone` (`QualifiedLead` for a chat ad's client); Google Ads         |
| `first_fit_paid`                                                   | the server, a first fit's payment captured                                                                                                          | Meta Conversions API as `Purchase` (physical store, or a chat ad's), its value; Google Ads, its value   |
| `service_paid`                                                     | the server, any other payment captured                                                                                                              | Meta Conversions API as `ServicePaid` (physical store), its value; Google Ads (Data Manager), its value |

Values are what was paid, before GST, in rupees. The server's events are recorded in `conversions` beside the write
that brings them about, and sent every five minutes by the cron; a platform that is down is tried again, and never
holds up a booking or Razorpay's webhook. A test record is never sent, nor a client erased or one who asked us to stop
(the client's page in the console, How they found us).

A client whose latest Meta ad was a click-to-WhatsApp ad has their booking, consultation done and first fit sent to
Meta as the chat's (ADR 0345): to the dataset linked to our WhatsApp account, under the ad's click ID, as
`LeadSubmitted`, `QualifiedLead` and `Purchase`, while a week old at most. Each goes one way or the other, never both.

## A try-on look shared

A try-on is marked for retargeting once its look reaches the person's WhatsApp, as WhatsApp's first receipt for the
message carrying it says (ADR 0362). It is recorded once a try-on in `retarget_signals` and sent by the cron's
`retarget_signals` job: to Meta as the custom event `TryOnLookShared` on the Pixel's dataset, under
`tryon_look_shared.<job ID>`, and to GA4 as `tryon_look_shared` on the visitor's `_ga` client ID, sent with the claim.
Only for a try-on claimed under the gate's notice `gate-v8` or later, which tells of it (counsel approved it on 3
December 2026), or inside WhatsApp, under a notice that links to the same words (ADR 0379), which goes to Meta alone, as
there is no visitor of the site's; never for one claimed under `gate-v7` or before, a test record, a person erased or who
asked us to stop, or a visitor who declined the cookie bar.

| Audience                               | Where | Rule                                                                                              |
| -------------------------------------- | ----- | ------------------------------------------------------------------------------------------------- |
| `RT - Try-on look shared 30d, no lead` | Meta  | `TryOnLookShared` in 30 days, leaving out `Lead` and `Contact`                                    |
| `RT - Try-on look shared 30d, no lead` | GA4   | `tryon_look_shared` in 30 days, leaving out `generate_lead`, `call_click`; shared with Google Ads |

`tryon_look_shared` is not a GA4 key event, and must never be made one: Google Ads would import it as a conversion.

## Click-to-WhatsApp ads

Meta's Page `1414059831782940` is linked to our WhatsApp number, +91 90345 72990 (WhatsApp account
`1801537914505774`, in Business Manager `1093720667002018`), and the ad set `120262136366100370`, paused, optimises
for conversations. The number's ID is `1479896471868226`. The dataset linked to the WhatsApp account is
`1643288730812622` ("Mane Man - WhatsApp chats", made by `POST /1801537914505774/dataset` on 3 December 2026), set as
`META_CHATS_DATASET_ID`. Site events stay in `4633949850213113`; chat-ad events go to `1643288730812622`. A client it
brings is put down to it this way:

1. A tap on the ad opens a chat with us. Its first message reaches MSG91's webhook (`/api/hooks/msg91`) with Meta's
   referral: the click ID `ctwa_clid`, the ad `source_id` and its `source_url`.
2. The message is a touch at once, channel Meta ads, holding all three: the first of the lead the message makes, or
   the next of whoever the number is.
3. Their consultation booked, consultation done and first fit paid go to Meta as the chat's, under `ctwa_clid`, as
   above; a service paid, or anything more than a week old, goes the main way.

Until `META_WABA_ID`, `META_CHATS_DATASET_ID` and `META_CHATS_TOKEN` are set ([go-live](go-live.md)), these clients'
events go the main way, matched by their hashed number alone.

## GA4 audiences

Remarketing audiences made in GA4 for Google Ads, each leaving out anyone who sent `generate_lead`:

| Audience                                 | ID            |
| ---------------------------------------- | ------------- |
| `RT - Site visitors 30d, no lead`        | `16463281106` |
| `RT - Try or book starters 30d, no lead` | `16463172182` |

GA4's "All Users" is on the Google Search campaign in observation mode: it reports on them and changes no bid or reach.

## Converted clients lists

A client whose first fit is paid is added, by their hashed number, to Google's Customer Match list and Meta's
customer-list audience "Converted clients", which the acquisition campaigns exclude
([ADR 0355](decisions/0355-converted-clients-audiences.md)). The cron's `audiences` job adds them within five minutes,
and takes them off again if they are erased, ask us to stop, or their first fit's payment is refunded in full. Each environment writes only to its own lists:

| List                        | Production           | Staging              |
| --------------------------- | -------------------- | -------------------- |
| Google Customer Match       | `9514232387`         | `9514232390`         |
| Meta customer-list audience | `120262129444360370` | `120262129444580370` |

## Campaign tags

Every link we pay for or put out carries `utm_source`, `utm_medium` and `utm_campaign`, written in small letters with
hyphens between words. Google's own click IDs (`gclid`, `gbraid`, `wbraid`) come with Google Ads' auto-tagging, which
stays on.

| `utm_source` | `utm_medium`  | For                                                                                                                                                                  |
| ------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `google`     | `cpc`         | Google Ads: search, display, YouTube ads                                                                                                                             |
| `meta`       | `paid_social` | Meta ads, Facebook and Instagram. Every Meta ad's URL parameters carry these: Meta adds `fbclid` to unpaid posts too, so without them an ad counts as organic social |
| `chatgpt`    | `cpc`         | ChatGPT ads                                                                                                                                                          |
| `reddit`     | `cpc`         | Reddit ads                                                                                                                                                           |
| `youtube`    | `social`      | An unpaid YouTube post or description                                                                                                                                |
| `whatsapp`   | `social`      | A link shared in WhatsApp groups or status                                                                                                                           |
| `newsletter` | `email`       | An e-mail                                                                                                                                                            |
| `partner`    | `offline`     | A salon or partner's poster, where no partner code applies                                                                                                           |
| `society`    | `offline`     | A society activation: written by its link, never by hand                                                                                                             |

`utm_campaign` starts with its city, or with `national`: `gurgaon-search-hair-systems`, `national-brand-search`. Spend
is split by city by that first word ([ADR 0148](decisions/0148-the-channel-rule.md)), or by the city its campaign link
was made for where the name starts with neither ([ADR 0399](decisions/0399-one-tap-on-an-ad-one-landing.md)).

One tap on an ad is one landing. The browser inside Instagram and Facebook writes the ad's tags onto the pages opened
after it: those are not read again, nor seen by GA4 or PostHog.

A robot's visit is no landing, nor sent to PostHog. Meta's and Google's own machines open an ad's page while they look it
over, as an ordinary phone: they are known by their network (`src/policy/robots.ts`).

## Channels

A touch's channel is the first of these that it carries: a friend's or a partner's code, a society's code, a Google
click ID, a click-to-WhatsApp ad, the campaign tags, Meta's click ID alone (organic social), the page or app before (a
search engine, a social site, another site), the channel a call was put under, a chat or a call with nothing else, and Direct.
A paid tag (`cpc`, `paid`, `paid_social` and the like) is always an ad's: Google's, Meta's, ChatGPT's or Reddit's by its
`utm_source`, and Other ads for a source we have no channel for. `utm_medium=email` is E-mail
([ADR 0403](decisions/0403-the-other-ads.md)).

A client's channel is their first touch's, unless a code reached us before their first consultation was booked, or ops
tagged them to a campaign link, whose channel then stands over both
([ADR 0421](decisions/0421-one-campaign-link-a-person.md)). Each client counts on one campaign link at most. Their
last touch moves only for a campaign's landing, which Meta's click ID alone is not. What
the client tells ops at the consultation is kept beside it, never in place of it.

## Ad spend

Google's and Meta's cost by day and campaign is read from their ad accounts each hour, the last 30 days and today so far
([ADR 0400](decisions/0400-ad-spend-from-the-ad-accounts.md)). On Growth › Spend these entries say **Ad account**. A day
and campaign read there is left out of a CSV imported after. One taken off stays off. Any other ad's spend is typed
there, under ChatGPT Ads, Reddit Ads or Other ads.

## Making a society activation's link

1. In the console, Growth › Campaign links › New society activation.
2. Type the society's name, its pincode and the day, and each cost: the stall fee, staff hours and the rate an hour,
   collateral, and anything else with what it was. Each cost goes on the figures as spend on that day.
3. Pick a discount code if the society has an offer. It is taken off the first fit by itself, and only for an address
   in the society's pincode.
4. Pick where it lands (Lands on): /book, the home page, the try-on, the range, one of the four hair systems or the
   city's Areas page, set once (ADRs 0351 and 0380).
5. Make link. The link is `maneman.in/s/<slug>`; it opens its page with `utm_source=society`, `utm_medium=offline`,
   `utm_campaign=<slug>-<yyyymmdd>` and the society's code in `soc`; on /book its pincode too, in `pincode`, which /book
   fills in and checks once the resident has given their name and number. The page keeps the pincode before the
   analytics tags tidy the address of everything but the campaign's tags, so no tag reads it.
6. Open the link's record from its name. Save the QR code as PNG for print, or SVG for a designer, and copy the link
   for WhatsApp. The society's code is in the same record, for anyone who types the link by hand.

An offer link (New offer link) is the same for an ad, a post or a newsletter, at `maneman.in/o/<slug>`, with the tags
picked from the lists above. Retiring a link sends it to its page with nothing, and keeps what it brought.

## Test mode

Staging sends Meta nothing: no event, no chat's and no client for its lists
([ADR 0398](decisions/0398-staging-sends-meta-nothing.md)). Its one dataset is production's, and an event under a test
code still reaches it. `META_CAPI_PROVIDER` is `stub` there, so each is answered by the stand-in and can be read in the
Worker's records.

`CONVERSIONS_TEST_MODE` is `"true"` on staging, always, so Google's are `validateOnly` and nothing counts. Each platform
sends once its secrets are set (`.dev.vars.example` lists them) and holds its conversions while none is; the steps are
in [go-live](go-live.md).

## PostHog

How the site and the client app are used, for the product and for Care's and Growth's cohorts, is measured with
PostHog ([ADR 0365](decisions/0365-posthog.md)), apart from what Google and Meta are told. It sees what GA4 sees and
more: every page and screen, taps, and a masked recording of half of the sessions; but a person only once their number
is proved, they sign in or they first book with us (a booking Care made included), under our pseudonymous key. Our
server gives that person their name and number, so the team can search for either
([ADR 0390](decisions/0390-a-clients-name-and-number-in-posthog.md)), and never an address.

- **What the teams pick from** are the named actions in `src/config/usage-actions.ts`, each an event we send or a page
  opened, under a plain name. `node --env-file=.env.posthog scripts/ops/usage-actions.ts --apply` writes them into
  PostHog, with the project's capture settings; a change there by hand is undone by the next run, so change the file.
- **The site's events** go to PostHog as to GA4 (`site/src/lib/usage.ts`), with `booking_step` and
  `hero_film_watched` to PostHog alone. **The app's** are in `apps/app/src/lib/usage.ts`. **Milestones from our
  records** (`src/config/usage-events.ts`) go through `usage_events` every five minutes, as the conversions do. The
  facts of a client newly keyed go within five minutes too, and a nightly pass sends those that changed.
- **Who is never measured:** a visitor who declined the cookie bar, on the site, from that moment (once they have
  booked, the milestones of our own records still go, with their name and number); a client who turned off "Help improve
  the app" in the app (what PostHog holds of them is deleted); a test record; an erased client.
- **Staging and local runs** send nothing to PostHog: their forwarder answers for it. A change is checked there by
  the browser tests, which decode what would have been sent, and in production by hand ([go-live](go-live.md),
  "PostHog").
- **Cohorts in the console** ([ADR 0366](decisions/0366-posthog-cohorts-in-the-console.md)): a cohort whose
  description in PostHog holds `[console]` is brought into Growth › Cohorts every hour, with the clients we know in it;
  a client's page (How they found us) gives their cohorts and newest named actions, each with its recording, and
  Care's panel beside a chat their cohorts and newest action. From a cohort Growth sends a WhatsApp message and lists
  who to call ([ADR 0367](decisions/0367-messaging-a-cohort.md)). Above them stand the people who have not booked yet, by
  how far they got, from our own records and so with those who declined cookies
  ([ADR 0391](decisions/0391-cohorts-before-a-booking.md)).
