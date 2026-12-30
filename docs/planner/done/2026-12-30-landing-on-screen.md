# A landing says whether its page was ever on screen

- **Asked:** "the ops portal counts more Meta visitors than PostHog has first views at landing. We think in-app browsers load some pages in the background. That is unproven, so measure it without dropping any landing." (30 December 2026)

## Means

- Each landing keeps whether its page was ever visible, and the Marketing page's table shows the visitors seen beside our site visitors.
- No landing is dropped, and nothing that credits, counts or sends one changes.

## Now

- Checked in main at ecc95f049 on 30 December 2026: `tellFirstView` (`packages/web-kit/usage-first-view.ts`) counts only a visible page, and our landing report does not look.

## Change

- `LandingSchema` (`src/routes/schemas/attribution.ts`): an optional boolean, on_screen.
- `site/src/lib/visit.ts`: send on_screen true if the page has been visible at any time before the report, else false. If false, send the same landing again, with the same landing_key and on_screen true, when the page first becomes visible.
- New migration: nullable touches.on_screen. Null means not known, as for every old row.
- `recordVisit` stores it. A repeat with the same visitor and landing_key may only turn false into true, and adds no row.
- Ops Marketing page, the table on whether the sources agree (`apps/ops/src/marketing/Agree.tsx`): keep our site visitors as they are and add "Seen on screen" beside them, counting distinct visitors with on_screen = 1. Show a dash for days before this shipped.

## Not in scope

- Channels, first or last touch, lead credit, and what goes to Meta and Google. The report stays after first paint, as now.
- Production is not touched; no person's name or number and no production figure in public.

## Done when

Tests, written first and seen to fail (`test/dom/site-visit-on-screen.test.ts`, `test/worker/attribution/touches.test.ts`, `test/worker/analytics/marketing.test.ts`):

- A visible page sends true.
- A hidden page sends false, then true once shown.
- A repeat never turns true into false, and adds no row.
- Old rows show a dash.
- The second report of one landing, its click ID kept already by the first, still turns false into true.

And `npm run gen`; the checks run by name, CI the whole; the owner told what changed, which tests ran with their results, and anything not done.

## Questions asked

1. Wait for a yes on the table's pictures before building the column? **Answer:** "no need to wait for screens for point 2. Go ahead directly"

## Open

- Nothing.
