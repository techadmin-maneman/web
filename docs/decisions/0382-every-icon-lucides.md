# 0382. Every icon Lucide's

- Status: accepted, on the owner's ruling of 7 December 2026, from a board of each icon beside Lucide's
- Date: 2026-12-07
- Topic: Platform
- Amends [0369](0369-glyphs-from-lucide.md): the two apps and the site draw Lucide's too

## Context

The ops console drew Lucide's icons (ADR 0316, ADR 0369). The client app, the technician app and the site drew the
house's own, which keep about 2 px more margin in the same box and turn square corners where Lucide's are round. A part
all of them share drew one set in the console and the other elsewhere.

The owner was shown the 45 icons the apps and the site drew, each beside Lucide's at the weight and size it is drawn on
screen, and the two apps' tab bars in both, and chose Lucide's for all of them.

## Decision

1. **Every icon is Lucide's** (1.70.0), its shapes copied into `packages/brand/icons.ts`, each joined into one path, and
   drawn with the set's round caps at the set's strokes: 1.6, and 2 in the technician app. No package is added.
2. **Four drawings stay:** WhatsApp's, LinkedIn's and Instagram's marks, which are theirs, and the before and after
   slider's handles.
3. **Each keeps its size and its box**, so nothing on a screen moves: only the drawing in the box changes.
4. **The house icons nothing draws are removed**, so none is drawn again by mistake. `useGlyph`, which chose between the
   two sets, goes with them.
5. **Lucide's licence is kept whole** in `packages/brand/lucide-licence.txt`, with the notice of Feather, which some of
   its icons are drawn from.

## Consequences

- Most icons ink about 2 px wider and taller in the same box; a page's back and paging chevrons ink a little smaller, and a
  row's onward chevron a little larger.
- A row's onward chevron in the apps is the one the rest of the page draws. It was the slider's handle.
- The arrow of a list the browser draws (`Select`) is the redesign's caret, drawn by the stylesheet, and stays.
- The design files' icon boards (`design/phase2`, `design/client-redesign`) show the house icons, as they were drawn
  then; this record is what the surfaces follow.
