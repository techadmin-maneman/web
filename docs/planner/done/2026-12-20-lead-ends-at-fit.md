# Lead status ends at a first fit or an own-patch service

- **Asked:** "Lead status ends at a fit or an own-patch service" (the heading of ask 29 in the owner's tech plan for the
  week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** API
- **Size:** S

## Means

A person stops being a lead once a first fit or an own-patch service is done. Someone with only a demo stays a lead.
Every place that reads who is a lead is checked.

## Now

- `leadSql` (`src/domain/clients/leads.ts`, line 10) counts anyone never fitted as a lead.
- `fittedSql` (`src/domain/clients/fitted.ts`) leaves out own-patch services, so own-patch clients stay leads.
- A one visit closed with no fit decision recorded stays a first fit (`src/domain/visits/one-visit.ts`), so that person
  counts as fitted.

## Change

- A done first fit or a done own-patch service ends lead status. People with only a demo stay leads.
- Every caller of `leadSql` gets checked: lead tasks, lead owners, Growth access.

## Not in scope

- What a lead or a client sees or is sent, beyond who counts as a lead.

## Done when

- A test person leaves the leads list after an own-patch service.
- A demo-only person stays on the leads list.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 29 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Lead status ends at a fit or an own-patch service"
2. Said back: a done first fit or a done own-patch service ends lead status, a demo alone does not, and every reader
   of who is a lead is checked. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech
   plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 6 of the plan, with asks 11, 24 and 25; needs PRs 4 and 5 merged first. Growth access to the profile
  (ask 7,
  PR 5) reads `leadSql`, so its refusal follows this rule.
- To settle during the build (the plan's point for ask 29): a one visit closed with no fit decision recorded stays a
  first fit (`src/domain/visits/one-visit.ts`), so that person counts as fitted. Worth closing in this pull request.
