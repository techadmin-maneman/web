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
3. **An hourly sync** (`usage_cohorts`, at 41 minutes past, `src/scheduled/usage.ts`) lists the marked cohorts and
   reads again only those PostHog has calculated since the last run, a cohort's keys through one HogQL query of at
   most 10,000 (more is logged, `usage_cohort_truncated`). A key is matched through `usage_keys`; one of an erased or
   test record, a client who turned measurement off, or a key to be forgotten matches no one, and nothing of it is
   kept. The plan's once a day after PostHog's recalculation became hourly: a cohort recalculates on its own clock,
   and a run that finds nothing new costs one call.
4. **A run out of calls stops where it is.** A cohort it did not reach keeps its members as they were, and is read on
   the next run; only a cohort PostHog no longer has, or no longer marks, is closed.
5. **Three console routes**, each in `ROUTE_NEEDS`: `GET /api/cohorts` and `GET /api/cohorts/{id}` for Growth and
   Customer Care, a cohort's members only within the reader's own places; `GET /api/clients/{id}/usage` for Customer
   Care and Growth, for a client in their reach. A member's way to be reached is WhatsApp when their latest
   `whatsapp_launches` consent is yes, and a call otherwise, as PR 3 will send. A client erased, made a test record or
   who turned measurement off is neither shown nor counted from that moment, before the sync lets them leave.
6. **A client's use** is their open cohorts, their ten newest named actions (`usageActionNameOf`,
   `src/config/usage-actions.ts`, the match that asks most winning), each with its recording, and their PostHog
   person. The events are read from PostHog when the page asks, kept five minutes for each key in the Worker's cache.
   Nothing of it is read or shown for a client who turned measurement off, and a client with no key yet has their
   cohorts alone. When PostHog cannot be read, the page says so and still gives their cohorts.
7. **The Worker's key reads as well as deletes** (`POSTHOG_API_KEY`: `query:read`, `cohort:read`, `person:write`,
   project 384810 alone). Without it, or when PostHog refuses it, the sync is held and the cohorts stay as they were,
   and a client's page says PostHog cannot be reached in place of their actions.
8. **A client's cohorts are theirs.** The data export gives them as "The groups your use of our site and app placed
   you in", with when they joined and left; erasure deletes them.

## Consequences

- Growth › Cohorts lists the marked cohorts with their clients now and those who joined today; a cohort opens beside
  the list to its members. A client's page gives their use on How they found us, and Care's panel beside a chat their
  cohorts and newest action.
- Staging has no PostHog project: its cohorts list is empty and a client's use has no actions. A test cohort marked
  `[console]` in production is checked by hand after the release.
- PostHog's count of a cohort is shown beside ours: the difference is the people we do not know, or no longer measure.
- Messaging a cohort's members (PR 3) reads the same tables.
