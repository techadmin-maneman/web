# A campaign link's People counts first contacts and opens them

- **Asked:** "Campaign link people" (the heading of ask 1 in the owner's tech plan for the week of 21 December 2026; the
  asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

A campaign link's People figure counts only the people whose first contact with us came through that link. The figure
opens the list of those people in a Drawer from the right, each linking to their profile, and the count equals the
list's length. #1126's jump to Clients narrowed to the link goes.

## Now

- A link's People figure counts anyone with any touch on it (`COUNT(DISTINCT t.person_id)` over `touches`,
  `src/domain/growth/campaign-links.ts`, line 121).
- Since #1126, a People figure above 0 opens Clients narrowed to the link
  (`apps/ops/src/campaign-links/CampaignLinksScreen.tsx`, `People`, line 164, going to `/clients?link=<id>`). The list
  reads `GET /api/clients?link=<id>` (`src/routes/ops/clients.ts`), which keeps anyone who came through the link at
  least once, by a visit to the site or a chat (`src/domain/clients/client-list.ts`, line 104), not first contact; the
  Clients filters offer the link as a choice (`apps/ops/src/clients/ClientFilters.tsx`).
- The People figure is a link with `textLinkLook({ compact: true, tight: true })`; `tight` (`packages/ui/TextLink.tsx`,
  `packages/ui/text-link.module.css`) widens the tap area only up and down, so a one-digit figure is a narrow target on
  a phone (a should-fix #1126's reviewers left for the next pull request).
- First contact is stored as `person_attribution.first_touch_id` (`migrations/0227_attribution.sql`).

## Change

- People counts those whose first contact came through that link (`person_attribution.first_touch_id`).
- The count opens the list of those people in a `Drawer` from the right, each linking to their profile. The figure no
  longer goes to Clients narrowed to the link. The list's read asks `need("growth", "view")`, as
  `GET /api/campaign-links` (`src/policy/console-routes.ts`).
- From #1126's reviews (the owner's rulings of 20 December 2026, item 3): the figure's tap area is a finger wide on a
  phone, through a horizontal `tight` look in `packages/ui`; and the figure's count matches the list it opens.
- Built from: "Campaign links, person's How they found us tab, Cohorts | People list in a `Drawer`; Tag to a link opens
  a `FormDrawer`; date range in `TableTools`" (the plan's screen by screen row for asks 1, 10 and 9). The plan's
  opening rule: a list of people behind a figure (ask 1) opens in a `Drawer` from the right.

## Not in scope

- Tagging a person to a link is ask 10, in the same pull request.
- The Clients list's own link filter (`apps/ops/src/clients/ClientFilters.tsx`) stays as it is.

## Done when

- A link's People count equals the length of the list it opens.
- Both the count and the list use first contact, and the list opens in a Drawer, not Clients.
- A picture at 390 px shows the figure's tap area a finger wide.
- A Growth login opening People sees everyone by name, clients included; a login without `clients_care: view` gets no names.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 1 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Campaign link people"
2. Since #1126 the figure opens Clients narrowed to the link; the plan says a Drawer. Which should the list be?
   Options: 1. Drawer, as the plan; 2. Keep Clients filter. **Answer:** "Drawer, as the plan"
3. Said back: the figure counts first contacts and opens them in a Drawer from the right, each to their profile, with
   #1126's tap-width and count fixes. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech
   plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 9 of the plan, with ask 10; needs PR 2 merged first, which adds the `touches(link_id, person_id)`
  index. PRs 10 and 11 need it merged; the Marketing page (ask 2) reads these first-contact people.
- Growth sees clients by name as Care does (the owner, 20 December 2026: "growth should have access to everything"). Names need `clients_care: view`,
  which Growth and Viewer hold; a custom role without it sees the count alone.
