# A landing says whether its page was ever on screen

The owner, 30 December 2026, in their own words. Checked in main at ecc95f049 the same day, and right: `tellFirstView`
(`packages/web-kit/usage-first-view.ts:177`) counts only a visible page, and our landing report does not look.

Problem: the ops portal counts more Meta visitors than PostHog has first views at landing. PostHog counts only when document.visibilityState is
"visible"; our landing report does not check. We think in-app browsers load some pages in the background. That is unproven, so measure it
without dropping any landing.

## Change

- `LandingSchema` (`src/routes/schemas/attribution.ts`): an optional boolean, on_screen.
- `site/src/lib/visit.ts`: send on_screen true if the page has been visible at any time before the report, else false. If false, send the same
  landing again, with the same landing_key and on_screen true, when the page first becomes visible.
- New migration: nullable touches.on_screen. Null means not known, as for every old row.
- `recordVisit` stores it. A repeat with the same visitor and landing_key may only turn false into true, and adds no row.
- Ops Marketing page, the table on whether the sources agree (`apps/ops/src/marketing/Agree.tsx`): keep our site visitors as they are and add
  "Seen on screen" beside them, counting distinct visitors with on_screen = 1. Show a dash for days before this shipped.
- Do not change channels, first or last touch, lead credit, or what goes to Meta and Google. Keep the report after first paint, as now.

STOP before building the new column: show the owner the table at 390 px and 1440 px, and wait for their yes.

## Tests, written first and seen to fail

- A visible page sends true.
- A hidden page sends false, then true once shown.
- A repeat never turns true into false, and adds no row.
- Old rows show a dash.
- With the ticket before this one in: the second report of one landing, its click ID kept already by the first, still turns false into true.

## Finish

As the ticket before this one: `npm run gen`; the targeted checks by name, CI the whole; nobody's name or number and no production figure in public;
production untouched; at the end the owner is told what changed, which tests ran with their results, and anything not done.
