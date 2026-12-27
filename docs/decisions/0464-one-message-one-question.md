# 0464. One message, one question, one notice

- Status: accepted
- Date: 2026-12-25
- Topic: Platform
- Amends [0462](0462-one-sheet-one-drawer-one-menu.md) on the size of the technician app's first script, now 148 KB
- Amends [0284](0284-the-first-screen-and-the-precache.md) on the technician app's later screens, now one part

## Context

What had just happened was said in seven ways: a message at the foot of the window that went with the screen that drew
it, a line in a drawer that then had to be closed, a line on the page, a button that turned into words, and in thirteen
places nothing. A question stood in a sheet, in the page or on a card. A refusal was a red line, mostly beneath the
buttons, told from a change saved by its colour alone. A page waiting for its data was one bar and one block, and a list
nobody had started showed a tick.

## Decision

1. **One message at the foot of the window** (`say`, drawn by `Messages` once in each app). It outlives the screen that
   said it, stands over whatever is open, and goes by itself, but not while somebody is on it. A new one takes the last
   one's place. Undo is passed only where the API puts the thing back; an Undo refused says why.
2. **One question** (`ConfirmSheet`), which opens on No. While its act is sent nothing closes; refused, it stays and says
   why. A sheet in the apps; in the console the end of the drawer already open, its answers in the foot, or a drawer of
   its own. It answers no press begun before it opened, or within half a second after, by finger, mouse or a key held:
   an answer may stand where what asked stood, and a second tap there sent a payment link nobody had confirmed. Every
   sheet keeps to the same, as it opens and as its title changes, with nothing for a screen to remember: its button may
   stand where the row, or the shutter, that brought it stood. As a panel opens or closes, or a technician's screen
   arrives, a second tap on the spot of the last does nothing for half a second either: No, tapped twice, started a
   visit at the door of a client not home. A press anywhere else on the page counts at once.
3. **One notice** (`Notice`) for what to read before acting and for what went wrong, on every surface, in the wash of its
   state with an icon. A form's refusal is one, just above its buttons (`Refused`). `ProblemCard` draws it. A line beside
   its own field or row is an `InlineMessage`, whose icon tells an error from a change saved.
4. **What is coming is drawn in its shape**, after 200 ms, and what comes fades in over it. What did not come is one line
   on a tint with Try again beside it, and a line that ends in just those words drops them. A box of a form is waited for
   by a box's shape, so nothing beneath it moves; a list, a record or a page, whose length is its data's, by rows.
5. **One empty look on a tint, in two sizes.** The tick is only for a list that was worked through.
6. **One failure screen** (`Broken`), one line across the window (`Banner`) and one ending (`Outcome`), whose disc is
   never the brand's gold: gold is no state.

This takes the place of the first two decisions of [0328](0328-a-notice-in-its-own-wash.md): a notice of information is on
the grey of nothing to do, not on blue, and an empty state has no ring.

## Consequences

- A message is said to a screen reader once, wherever it moves. A failure's reference and its button are not part of what
  is said.
- A test that waits for a message looks for its role in the page, not beside what was pressed.
- `Toast` stays as the way a console screen says a message by drawing it; it draws nothing itself.
- The blocks of a loading shape keep the console's own `--loading-ground`: on its dark ground the shared shade is the tint
  a figure's tile stands on, and the blocks in it would not be seen.
- The parts every screen shares are many, and built as a file for each set of screens that shares them, so the client app
  loads its first screen as one file (`apps/app/vite.config.ts`): on a slow phone each more request costs more than what is
  in it. The technician app's later screens are one part (`apps/tech/src/screens.ts`), which keeps its page at two files and
  what the phone keeps within its size.
- The technician app's words are two files: what the sign-in and the SOS say (`apps/tech/src/content/first.ts`), in its first
  script, and the rest (`apps/tech/src/content.ts`), which comes with the signed-in part. Anything the first script draws
  reads the first file, or all the words stand in front of the sign-in; its budget is 148 KB, so the build says so.
- Its one stylesheet is held to 29 KB gzipped. A slow phone is sent about 30 KB in each round trip, and the last one makes
  the sign-in 150 ms later. A class is named by its own name and its stylesheet's alone (`scopedName`).
- The console and the technician app fetch `Messages` behind their first screen, which has nothing to say yet; what is said
  before it is here is kept for it.
- Tests: `test/dom/ui-messages.test.ts`, `test/dom/ui-question.test.ts`, `test/dom/ui-notices.test.ts`,
  `test/dom/ui-states.test.ts`, `test/dom/ops-form-refusal.test.ts`, `test/dom/tech-said.test.ts`.
