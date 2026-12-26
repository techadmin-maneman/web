# 0462. One sheet, one drawer, one menu

- Status: accepted
- Date: 2026-12-25
- Topic: Platform
- Amends [0225](0225-the-console-on-a-desk-and-a-phone.md) on the console's drawer on a phone, which filled the window
- Amends [0247](0247-the-steps-left.md) on the technician app's JavaScript budget, 200 KB
- Amends [0284](0284-the-first-screen-and-the-precache.md) on what the technician app's first screen loads, and its budget

## Context

What opens over a page did so in several ways. A sheet had a bare Close above it or a title and a cross inside it, and
its title was written again by each screen. There were three ways to one drawer. A panel's way out was written in its
styles and never seen, since the screen that opened it took it off the page first. A menu could run past the window's
foot, and the arrow keys did nothing in it.

## Decision

1. **A sheet from the foot on both apps, a drawer from the right on the console, and there a sheet on a phone**: `Sheet`
   and `Drawer`, each with its title, one cross and a foot for its buttons. The part draws the frame; a screen gives it
   words.
2. **It closes the ways a person tries**: the cross, Escape, outside it, and on a phone Back and a drag down. While it is
   held none of them does anything. A press outside a drawer something was typed in does nothing either.
3. **The dialog closes at once, and a copy of it is seen leaving** (`packages/ui/overlay-leave.ts`). The page is free from
   the press; the copy is inert, unnamed and gone within 300 ms. An overlay kept open for its way out would hold the
   keyboard and the page meanwhile, and would need every screen to wait before taking it away.
4. **A step further in is the same panel**, with Back at its head, not a second one over it.
5. **A menu stands in the browser's top layer**, inside the window, and scrolls there. The arrows and letters move along
   it. On a phone it is a sheet.
6. **A list to choose from that may pass ten is a `PickList`**, with a box that narrows it. A list the server searches is
   a `SearchMenu`, whose first result is marked as soon as something is typed, so what Enter opens is always seen.
7. **The technician app's first script is the sign-in and the SOS**, in 158 KB. Every sheet's new ways out made it slower
   to open on a slow phone, so what only a signed-in phone draws, Today among it, is a part of its own
   (`apps/tech/src/SignedIn.tsx`): fetched behind the sign-in, kept by the service worker, and drawn at once when it is
   here. The SOS and its sheet stay in the first script, so an unsent one is said whatever else does not load.
   With that part the two are held to 173 KB, so neither grows by what the other gives up.

## Consequences

- A test that waits for a panel to go looks for its role: the copy still has its words, and nothing else has them twice.
- A browser without `showPopover` shows no way out: the panel is simply gone.
- `FormDrawer` is `Drawer` by its old name, for the flow builder alone.
- A drawer opened over a drawer, and a question's own look, stay as they are for now.
- Tests: `test/dom/ui-overlay-leave.test.ts`, `test/dom/ui-sheet-drag.test.ts`, `test/dom/ui-held-drawer.test.ts`,
  `test/dom/ui-held-sheet.test.ts`, `test/dom/ui-phone-and-pickers.test.ts`, `test/dom/tech-signed-in-part.test.ts`,
  and `e2e/tech/first-script.e2e.ts` for the SOS where the rest of the app does not load.
