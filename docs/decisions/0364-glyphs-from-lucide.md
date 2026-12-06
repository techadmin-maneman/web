# 0364. Glyphs from Lucide: four in the house set, and the console's navigation

- Status: accepted, on the owner's brief of 6 December 2026 (the UI polish pass) and their rulings that day
- Date: 2026-12-06
- Topic: Platform
- Follows [0316](0316-every-console-action-an-icon.md) on how a Lucide shape joins the set

## Context

Four of the house glyphs read poorly at the sizes the apps draw them. The wrench beside the client's Report an issue
read as a screwdriver. The three dots of More were each a round cap on a line of no length, so a dot was as wide as the
stroke: 1.4 px at 21 px. The technician's Copy, beside the way in on a job, drew two squares with no corners. The flag
beside a client's concern had a notched fly, which read as a pennant at 18 px.

The console is the one surface that draws both sets: its buttons are Lucide's (ADR 0316), and its navigation and frame
were the house's. The house glyphs keep about 2 px more margin in the 24 px box, so side by side they inked smaller:
at the side nav's 18 px, Tasks inked 13.2 px against an action's 16.2 px. The polish brief allows 1 px.

The polish pass of 6 December 2026 rendered each beside Lucide's, at both strokes (1.6, and the technician app's 2)
and at 18, 21 and 24 px on a phone's screen. The owner chose Lucide's for each.

## Decision

1. **Copy, Flag, More and Wrench are Lucide's** (1.70.0, ISC), as the console's action icons are (ADR 0316): each
   joined into one path, a rectangle and a circle written as the lines they are, drawn with the set's round caps at
   the set's strokes. `packages/brand/icons.ts` carries Lucide's notice beside them.
2. **More keeps Lucide's dots** (a ring of radius 1, which a stroke of 1.6 or 2 fills). A larger ring left a hole
   at 1.6, so it reads as three rings instead of three dots.
3. **The console's navigation and frame draw Lucide's** counterparts, kept in `packages/brand/action-icons.ts` beside
   the actions: house, list-checks, square-kanban, user, message-circle, users, package, inbox, indian-rupee,
   trending-up and chart-column for the entries; sliders-horizontal for Settings, panel-left for the fold, map-pin
   for the city, search, triangle-alert, and the chevrons. The client and technician apps keep the house glyphs their
   prototypes drew. Today and Money are included though the sheet did not list them, so the navigation is one set.
4. The house glyphs only the console drew (tasks, board, people, tray, rise, bars, sliders, fold, up, down) are
   removed from `icons.ts`.

## Consequences

- The client app's Report an issue and a concern's flag, the console's More tab on a phone, and the technician's Copy
  change their drawing. The console's navigation, its fold, its city, its search, the dispatch board's steps and
  warning, and a list's up and down change to Lucide's.
- The disclosure's plus draws only from `icons.ts`: its upright, the plus less the minus, is named there
  (`GLYPHS.upright`, the house's own line) rather than written as a path in `packages/ui/Disclosure.tsx`.
- The parts `packages/ui` shares draw Lucide's in the console too, so the console draws one set throughout: a part
  asks `useGlyph(house, lucide)` (`packages/ui/icon-actions.ts`), which gives Lucide's where the console's
  `IconActions` holds. The search box, the pager's and a fold's chevrons, a row's onward chevron, a drawer's and a
  chip's cross, a checkbox's, a choice's and an empty state's tick, a list's arrow, and a notice's ringed i (Lucide's
  `info`, added to the set) and warning triangle change in the console only.
- The client and technician apps, and the site, keep the house glyphs their prototypes draw. The owner asked whether
  every surface should draw Lucide's, and chose to settle it in a PR of its own after this one: the design files'
  icon boards first, then the apps and the site. The brand marks, the before-and-after slider's handles and the
  client app's own nine glyphs have no Lucide counterpart.
