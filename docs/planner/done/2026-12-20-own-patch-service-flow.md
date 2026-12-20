# Own-patch clients follow the regular service flow

- **Asked:** "Own-patch clients follow the regular service flow" (the heading of ask 25 in the owner's tech plan for the
  week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** technician app, API
- **Size:** M

## Means

Own-patch clients get the same next-service offer, WhatsApp reminder, At-risk task, follow-up services and
replacements as our fitted clients, proved by tests. The hair profile step also shows on their own-patch visits. This
covers ask 30, the own-patch customer profile.

## Now

- `src/domain/visits/next-visit.ts` offers another service after an own-patch service, and the reminder and At-risk
  task read done visits.
- Checked in code: the reminder takes the same path as a fitted client's, due from the last service by the package's
  days, else 30 (`everyDaysSql` in `src/domain/booking/packages.ts`). No test proves it yet.
- The hair profile step (`PROFILE_STEP` in `src/policy/in-job-steps.ts`) shows today only on a demo, a one visit and a
  first fit.

## Change

- Tests that prove the next-service offer, the WhatsApp reminder and the At-risk task for own-patch clients, and that
  their follow-up services and replacements run as for our fitted clients.
- Extend the hair profile step (`PROFILE_STEP`) to these visits.

## Not in scope

- The own-patch list, messages and first-service rule: ask 11. When lead status ends: ask 29.
- A service interval set per client: ask 31, PR 7.

## Done when

- Tests pass for own-patch clients' next-service offer, WhatsApp reminder, At-risk task, follow-up services and
  replacements.
- The hair profile step shows on own-patch visits.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 25 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Own-patch clients follow the regular service flow"
2. Said back: tests prove that own-patch clients get the next-service offer, reminder, At-risk task, follow-up services
   and replacements as fitted clients do, and the hair profile step shows on their visits. This covers ask 30. Is that
   right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time" (20
   December 2026)

## Open

- Build order: PR 6 of the plan, with asks 11, 24 and 29; needs PRs 4 and 5 merged first.
- Ask 30 (own-patch customer profile) needs no ticket of its own: asks 11 and 25 cover it.
