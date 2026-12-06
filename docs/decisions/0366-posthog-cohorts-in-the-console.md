# 0366. PostHog's cohorts in the console

- Status: accepted, on the owner's rulings of 6 December 2026
- Date: 2026-12-06
- Topic: Platform

## Context

Care and Growth build cohorts in PostHog from the named actions ([ADR 0365](0365-posthog.md)), and want to act on them
from the console: who is in a cohort, and what a client did on the site and in the app, beside their page and their
chat. Messaging a cohort is PR 3, under its own decision. The design is `docs/posthog/DESIGN.md`, its plan
`docs/posthog/PLAN.md` ("PR 2 outline").

## Decision

1. **A cohort is shown in the console when its description in PostHog holds `[console]`.** PostHog's API does not
   give a cohort's tags, so the mark is in the words Growth already writes. A deleted cohort, or one whose mark is
   taken out, closes in the console and its members leave.
2. **Its members are kept in our own tables**, `usage_cohorts` and `usage_cohort_members` (migration 0259), one row
   for each time a client is in a cohort, from when they joined to when they left. The console reads these, never
   PostHog, for a cohort's page.
3. **An hourly sync** (`usage_cohorts`, at 41 minutes past, `src/scheduled/usage.ts`) lists the marked cohorts, a
   page of PostHog's list a call, and reads again only those PostHog has calculated since the last run, a cohort's
   keys through one HogQL query. Only keys of ours are read (32 hex characters: an ID PostHog made for a visitor is
   never one), at most 10,000; a cohort with more is read in part (`usage_cohort_truncated`): who is found joins, no
   one leaves, and it is read again on the next run. A key is matched through `usage_keys`; one of an erased or test
   record, a client who turned measurement off, or a key to be forgotten matches no one, and nothing of it is kept; a
   client erased or turned off between the run's read and its write does not join. The plan's once a day after
   PostHog's recalculation became hourly: a cohort recalculates on its own clock, and a run that finds nothing new
   costs a call a page of the list. A client who turns measurement off leaves every cohort at once: their rows are
   deleted as their choice is written (migration 0259's trigger).
4. **A run out of calls stops where it is.** A cohort it did not reach keeps its members as they were, and is read on
   the next run; a page of the list it could not read, or had no call for, closes nothing, nor does a list whose count
   changed between its pages, since a cohort made or deleted meanwhile moves the rest across them. Only a cohort
   PostHog no longer has, or no longer marks, is closed. A cohort's "Updated" is the last run that found its members
   as PostHog has them, by reading them or finding PostHog had not calculated it again; it is blank until the first.
5. **Three console routes**, each in `ROUTE_NEEDS`: `GET /api/cohorts` and `GET /api/cohorts/{id}` for Growth and
   Customer Care, a cohort's members only within the reader's own places; `GET /api/clients/{id}/usage` for Customer
   Care and Growth, for a client in their reach. A member is reached as PR 3 will send (`docs/posthog/PLAN.md`, 3.4):
   by WhatsApp where their latest `whatsapp_launches` consent is yes; by a call where they let us contact them and
   never turned our WhatsApp off (a STOP reply that withdrew a consent, a stop link or the app's switch); otherwise
   not at all, as a number given up to its new holder is never. A STOP reply from a client who had given no WhatsApp
   consent writes nothing (`stopByReply`), so until PR 3's call list reads the reply itself (PLAN 3.4) the console
   shows one otherwise reached by a call as reached by a call still; it sends and dials nothing. A client erased, made a test record or who
   turned measurement off is neither shown nor counted from that moment.
6. **A client's use** is their open cohorts, their ten newest named actions (`usageActionNameOf`,
   `src/config/usage-actions.ts`: the match that asks most winning, and between equals the first listed, so a page's
   own name before a wider one), each with its recording, and their PostHog person. The events are their person's in
   PostHog, so pages opened before PostHog was told their key count, read when the page asks; the named actions alone
   are kept five minutes in the Worker's cache, under a hash of the key. Nothing of it is read or shown for a client
   who turned measurement off, or of a test record, and a client with no key yet has their cohorts alone. When
   PostHog cannot be read, the page says so, offers to try again and still gives their cohorts. Links go to PostHog
   only from a platform with a project: staging's stub has none, so it gives none.
7. **The Worker's key reads as well as deletes** (`POSTHOG_API_KEY`: `query:read`, `cohort:read`, `person:write`,
   project 384810 alone). Without it, or when PostHog refuses it, the sync is held and the cohorts stay as they were,
   and a client's page says PostHog cannot be reached in place of their actions.
8. **A client's cohorts are theirs.** The data export gives them as "The groups your use of our site and app placed
   you in", with when they joined and left, by the names Growth gave them in PostHog: a cohort's name is written to be
   read by the client it holds. Erasure deletes them.

## Consequences

- Growth › Cohorts lists the marked cohorts with their clients now and those who joined today; a cohort opens beside
  the list to its members. A client's page gives their use last on How they found us, and Care's panel beside a chat,
  last, their cohorts and newest action, with its recording and their PostHog person: each waits on PostHog, so
  nothing above it moves when it lands.
- Staging has no PostHog project: its cohorts list is empty and a client's use has no actions and no links. A test cohort marked
  `[console]` in production is checked by hand after the release.
- PostHog's count of a cohort is shown beside ours: the difference is the people we do not know or no longer measure,
  test records, those in places beyond the reader's, and, for a cohort read in part, those past the cap.
- Messaging a cohort's members (PR 3) reads the same tables.
