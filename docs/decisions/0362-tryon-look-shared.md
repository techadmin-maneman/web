# 0362. A try-on look shared, a retargeting signal and never a lead

- Status: accepted, on the owner's rulings of 3 December 2026. Amended by [0398](0398-staging-sends-meta-nothing.md):
  staging sends Meta nothing
- Amends [0288](0288-attribution-and-conversions.md) on what the try-on tells GA4, Meta and Google Ads
- Date: 2026-12-03
- Topic: Platform

## Context

The try-on sent four events from the browser: `try_on_started`, `try_on_gate_shown`, `try_on_claimed` and
`tryon_complete`, each to GA4 and each to the Meta Pixel as a custom event; `try_on_claimed` was also a Google Ads
conversion through a `tryOnLabel` the production site never loaded. `tryon_complete` fired when the render was asked
for, before any look existed, and whatever became of it.

The owner ruled on 3 December 2026:

1. For marketing, the only leads are a booking (/book) and a call. A try-on is not a lead.
2. A try-on is a secondary action, marked for retargeting.
3. It fires only when the look is shared, which is when it reaches the person's WhatsApp.
4. It goes only to people who agreed to the gate's notice `gate-v8` or later, which counsel approved that day.

The gate's notice until then, `gate-v7`, said "Marketing: None", and named only YouCam and WhatsApp as who the look
reaches. `gate-v8` keeps its line and tells, in the try-on's section of /notices, that a look reaching WhatsApp is told
to Meta and Google, with the number hashed, for our ads.

The look reaches WhatsApp after the render, often after the visitor has left the page. Only the server learns of it,
from WhatsApp's receipt for the message carrying it.

## Decision

1. **The signal.** `tryon_look_shared` is recorded once a try-on, by its first look, when WhatsApp's first receipt for
   the `tryon_result` message arrives, delivered or read, in the same batch that records the receipt
   (`src/domain/messages/inbound.ts`). A second look of the same photograph, or a second receipt, adds nothing. Nothing
   is recorded on the claim, the render or a look that never reached the phone. It lives in `retarget_signals`, a
   table of its own beside `conversions`, which it is not.
2. **Meta.** A custom event, `TryOnLookShared`, through the Conversions API to the Pixel's dataset
   (`4633949850213113`), under the event ID `tryon_look_shared.<first look's job ID>`: the number hashed, our person
   ID hashed, and the claim's cookies, address and browser where the visitor did not decline. A website event where
   the browser is known, else our system's. Never `Lead`, and no ad set optimises for it.
3. **GA4.** `tryon_look_shared` through the Measurement Protocol to the site's stream, on the client ID from the
   visitor's `_ga` cookie and in the session from the stream's own cookie, both sent with the claim and kept on the
   job. Not a key event, so it is never imported into Google Ads as a conversion. The secret is `GA4_MP_API_SECRET`;
   the provider var `GA4_MP_PROVIDER`. A try-on whose page had no GA4 cookie is not sent to GA4.
4. **Google Ads.** No conversion action. Google Ads reaches these visitors only through GA4 audiences shared with it.
   The site's `tryOnLabel` is removed.
5. **The browser.** `tryon_complete` is removed. `try_on_started`, `try_on_gate_shown`, `try_on_claimed` and
   `try_on_failed` stay, for GA4's funnel alone: none reaches the Meta Pixel any more.
6. **Who is never sent.** A test record, a person erased or who asked that nothing of theirs go to Google or Meta (Stop
   sharing lets their waiting signals go), a try-on claimed under a notice that did not tell of it (7), and a visitor
   who declined the cookie bar at the claim, whose GA4 IDs are never kept. The claim keeps the bar's answer on the job
   (`tryon_jobs.ad_consent`), and a decline where the browser had declined already, as the claim's touch is written
   after it and may fail. A Decline after the claim marks the claim's touch where that was written (one the hourly
   backfill writes in its place names no browser), and either skips the signal as `ad_consent_denied`. Each
   platform's sends wait, are retried and are given up as the conversions' are, in a cron job of their own
   (`retarget_signals`, every five minutes). Meta
   takes one up to a week old, GA4 up to three days. In test mode Meta's go to Test Events and GA4's to its validation
   server, so nothing counts. GA4's collect endpoint answers 2xx to every send it receives, with a wrong secret or
   stream too, so a wrong GA4 secret is never refused or alerted: it is checked in GA4 itself (Realtime, or DebugView
   on staging) once set.
7. **The notice.** The signal goes only for a try-on whose first look was claimed under a notice that tells of it:
   `AD_SHARING_GATE_NOTICES` in `src/config/notices.ts`, `gate-v8` alone today, to which a later notice is added by
   name. The claim keeps its gate notice on the job (`tryon_jobs.gate_notice`); a look claimed under `gate-v7`, or
   before the notice was kept, is skipped as `notice_without_ads`, when recorded and again when sent. `gate-v7` and
   `photo-v7`, which recorded the section's rows as they then were, keep those words, written out. `photo-v8`, the
   photo's line unchanged, records the rows `gate-v8` shows, on the owner's word of 3 December 2026, so the photo and
   the gate agree to one text.
8. **The audiences.** Meta: a website custom audience on `TryOnLookShared`, 30 days, excluding `Lead` and `Contact`.
   GA4: an audience on `tryon_look_shared`, 30 days, excluding `generate_lead` and `call_click`, shared with Google
   Ads. Both are made in the platforms; neither is targeted until the owner adds it to an ad set or campaign.

## Consequences

- A try-on is no longer a lead anywhere: Meta's `Lead`, GA4's key events and Google Ads count only bookings and calls.
- The signal is truer than any browser event could be: it fires for a look that reached the phone, after the visitor
  has left, and never for a test record.
- The visitor's GA4 client and session IDs are personal data: they are in the client's export and blanked on erasure.
- A try-on claimed before the release that shows `gate-v8` is never sent. The site and the API ship together: the
  claim refuses any notice but the current one.
- Future work: adding try-on sharers to Customer Match and a Meta customer list by their hashed number, which `gate-v8`
  covers, as a change of its own on [0355](0355-converted-clients-audiences.md)'s pattern.
