# Ops tag a person to a campaign link

- **Asked:** "Ops tag a person to a campaign link" (the heading of ask 10 in the owner's tech plan for the week of 21
  December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

From a person's profile, ops can tag them to a specific campaign link. The tag replaces their attributed source, so
they count as that link's first contact and on the Marketing page, and each tag is audited.

## Now

- Ops can pick "how they heard" at channel level (`src/policy/heard-from.ts`, ADR 0389), kept beside the touch-based
  source and never replacing it.
- Organic-search clients are never asked how they heard, which is how a society standee lead showed as organic search.
- The person's How they found us tab is `apps/ops/src/clients/FoundUs.tsx`; first contact is
  `person_attribution.first_touch_id` (`migrations/0227_attribution.sql`).

## Change

- From the profile, ops tag a person to a specific campaign link.
- The tag replaces their attributed source, so they count as that link's first contact (ask 1) and on the Marketing
  page (ask 2).
- Each tag is audited.
- The tag route asks `orGrowthsLead("clients_care", "act")`, as `POST /api/clients/{id}/heard-from` on the same tab
  (`src/policy/console-routes.ts`).
- A tag never moves partner or referrer credit: `channel_attributions` (read in `src/domain/attribution/attribution.ts`)
  stays as it is.
- Built from: "Campaign links, person's How they found us tab, Cohorts | People list in a `Drawer`; Tag to a link opens
  a `FormDrawer`; date range in `TableTools`" (the plan's screen by screen row for asks 1, 10 and 9).

## Not in scope

- Changing the channel-level "how they heard" choice or who is asked it.

## Done when

- A tagged person moves to the chosen link on the campaign link's People and on the Marketing page.
- The audit log shows who tagged them.
- A tag leaves `channel_attributions` and a partner's or referrer's credit unchanged.
- A login without the tag route's permission is refused.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 10 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Ops tag a person to a campaign link"
2. Said back: ops tag a person to a campaign link from their profile, the tag replaces their attributed source so they
   count as that link's first contact and on the Marketing page, and each tag is audited. Is that right? **Answer:** the
   owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 9 of the plan, with ask 1; needs PR 2 merged first, which adds the `touches(link_id, person_id)`
  index. The Marketing page is ask 2 (PR 11), built after this
  one, so "on the Marketing page" is checked there.
