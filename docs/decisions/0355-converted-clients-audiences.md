# 0355. Converted clients lists on Google and Meta

- Status: accepted, on the owner's brief of 2 December 2026. Amended by [0398](0398-staging-sends-meta-nothing.md):
  staging sends Meta nothing
- Amends [0288](0288-attribution-and-conversions.md) on what Google and Meta are given of a client
- Date: 2026-12-02
- Topic: Platform

## Context

Our ads are for a first fitting. A client already fitted who sees them costs us a click and learns nothing new. The
owner made a "Converted clients" list on each platform, one for each environment: Meta's customer-list audiences
120262129444360370 (production) and 120262129444580370 (staging) in ad account 29024836017144602, and Google's
Customer Match lists 9514232387 (production) and 9514232390 (staging) in Ads account 7828921498. Acquisition ad sets
exclude them. The owner asked that each paying client be added, hashed, as they become one, and that the lists keep
paying clients out of acquisition ads.

## Decision

1. **Who joins.** A client joins both lists once, when their `first_fit_paid` conversion (0288, point 8) is recorded:
   a row for each platform in `audience_members`, written in the same batch. A later payment, or the same write again,
   adds nothing. A test record, or a client who asked that nothing of theirs go to Google or Meta, is kept as skipped
   at once; one erased, or whose first fit was before sending began (`CONVERSIONS_FROM`), is skipped when the row is
   reached.
2. **What goes.** Their number alone, hashed as each platform takes it: Google, SHA-256 of the E.164 number, through
   the Data Manager API's `audienceMembers:ingest`, with Customer Match's terms accepted and the consent /book's line
   gives, under the service account the conversions use; Meta, SHA-256 of the digits with the country code, through
   `POST /{audience}/users` with the schema `PHONE_SHA256`, one hash a row. The hash is kept on the row from the first
   try to add it until the list has let it go, so a client is taken off by the same hash, even one whose add got no
   answer.
3. **Leaving.** An erasure, Stop sharing on the client's page, or a full refund of the payment that made them a
   client (their first fit's) takes them off both: a row a list holds, or may hold since an add was sent, is removed
   by `audienceMembers:remove` and `DELETE /{audience}/users`, and the hash blanked; one never sent never is. Each
   outcome is written only while the row is as the run read it, so a client who leaves while an add is on its way is
   taken off by the next run.
4. **Its own job.** The cron's `audiences` job, every five minutes, apart from the conversions and in a minute no job
   that calls Books or Razorpay shares, ten clients a platform a run: a list that fails never holds up or repeats a
   conversion. Any call that fails is tried again 1, 5, 30, 120 and 720 minutes on; an add is then given up, and a
   removal tried every 720 minutes for as long as it takes. A removal the platform refuses is tried every 720 minutes
   too, never recorded as done. A refusal of our account or the list (a token lapsed, access gone, a list the account
   does not hold) holds that platform's rows an hour, no try spent, and tells ops once under
   `audiences_held:<platform>`; a refusal of a client, added or taken off, tells them once under
   `audiences_refused:<platform>`, as it is often every client's. Meta's codes for too many calls to the account's
   audiences, 80003 and 80004, are tried again.
5. **Settings.** `GOOGLE_ADS_AUDIENCE_LIST_ID`, read beside Google's conversion secrets; `META_AUDIENCE_ID` and
   `META_AUDIENCE_TOKEN`, all or none, beside Meta's. The token is a system user's with `ads_management` on the ad
   account, apart from the Conversions API's, which cannot write to an audience; one token serves both environments.
   A list not set is off and its rows wait. The start refuses another environment's list: production's IDs anywhere
   but production, staging's in production. Staging's Google calls are validate-only in test mode; Meta has no test
   mode for a list, so staging writes to its own.
6. **What clients are told.** The privacy policy's words on sharing a hashed number with Google and Meta are counsel's
   to extend to these lists; the owner parked them on 2 December 2026.

## Consequences

- A paying client leaves the acquisition ads within one run of the five-minute job, once the platform has matched
  their number; Meta and Google each take some hours to apply a change.
- A client whose first fit was refunded in full and who pays for another later is not put back on the lists: the
  later payment is a service paid (0288's consequences), and a client joins only by a first fit paid. It is rare.
- Each platform must have the list's terms accepted: Customer Match's in Google Ads, Meta's Custom Audience terms for
  the ad account.
- Tests: `test/worker/attribution/audiences.test.ts`, `test/worker/attribution/audience-requests.test.ts`,
  `test/worker/platform/guard-conversions.test.ts`.
