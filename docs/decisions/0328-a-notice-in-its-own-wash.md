# 0328. A notice in its own wash, one empty state, and every option in view

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The 25 November design-vs-built audit found the console drawing the same kinds of thing several ways. A page-level note
that the 22 November redesign draws as a tinted bar with an icon (`.note`) was a plain muted line on Purchasing,
Technician pay, Words, Packages and the supply plan. Nothing to show came in three looks: a muted line, a box ruled in
dashes, and the redesign's ringed tick with words, which no screen drew. A client's payment states were plain words
where Money's Payments draws badges, and "In the books" a badge where the redesign writes words. Some words were the
system's: the Care team's empty line spoke of access grants, Words named places by their keys, and Activity named staff
by their e-mail.

On 25 November the owner added: "There are a few places where all the options for selection are not shown up front
(e.g. in technician working hours, I have to first unselect the city hours to see the options of setting it
ourselves). This is not intuitive. Check where this kind of behaviour is repeated and fix everything."

## Decision

1. **A notice** (`packages/ui/Notice.tsx`): an icon and its words on a wash, information on the blue, something to put
   right on the amber, something wrong on the red, at the redesign's 11 by 14 px, 10 px gap and 13.5 px words. The
   words say it all; the icon is the eye's. It replaces the plain line at Purchasing's letterhead (information), the
   Cities served with no technician, Technician pay's technicians with no grade, Packages not yet sold, Words' changes
   not published (the amber with the ringed i, as drawn) and the supply plan's lead times past the forecast (warning).
   Its two glyphs are the redesign's, in the brand's `GLYPHS`. A link in its words runs in their line (`TextLink`'s
   inline look), not on a tap's height of its own, so the notice keeps the redesign's height.
2. **One empty state in the console**, as the redesign's `empty()` draws it: in a panel, a table or a record's tab, a
   glyph in a 44 px ring, a tick unless the caller names another (a camera on Photos, a magnifier where a search found
   nothing), what there is none of as a semibold title, why beneath where it says, and the way to add the first beneath
   that, at the middle. In a narrow card at a page's side (a client's address, notes and alerts), one muted line, as the
   redesign's side cards say "None yet." (`look="line"`). The client app's page look is unchanged.
3. **Every option in view.** A choice no longer hides the boxes of the other way. Each way is a radio with its own
   boxes beneath it (`packages/ui/RadioWithFields.tsx`), both ways' boxes in view, those of the way not chosen quieter;
   a box typed in chooses its way.
   - A technician's working hours: "Their city's hours", or "Their own week" with its days and times. A day or a time
     changed chooses their own week; the city's chosen again keeps what was typed.
   - A discount code: "Type a code" with its box, or "Generate single-use codes" with how many. "Total uses" is in
     view for a batch too, greyed, saying each generated code is used once; the cap for an amount off, greyed, saying
     it is only for a percentage.
   - A technician's leave: the first day, then "Whole days" with the last day, or "Part of one day" with its two times.
     Part of one day lets go of a last day typed, where it reads, as it cannot have one.
   - A client's hair profile: the transplant's year is in view; a year typed ticks Transplant.
   - Left, as the choice decides what the form is rather than hiding a way of answering it: a stock movement's kind
     (its places and note follow the kind), Areas' steps, a visit's late terms, a dispute's uphold, a task's reason, the
     move pickers and the confirmation bars. The technician app's "Type it instead" under its camera is that app's
     fallback by its own design.
4. **States as the redesign marks them**: a client's payment state, and a payment link's beside it, is a badge in
   Money's tones; "In the books" is words.
5. **Plain words**: the Care team's empty state is "No Care team yet", why ("Give someone Customer Care access on
   Staff."), and the way to Staff; Words names a place as "Top of the page, title", "Header, menu link 1", leaving a
   key's bare "label" off (a "text" stays, as a label and its text may sit side by side), each line of a page by a place
   of its own; Activity names staff by name in its sentences, and keeps the e-mail in its details and its download,
   where a person is matched.
6. **The shared look's loose ends**: an icon link-button's lit square is rounded as the button squares are; a Delete
   in a record's foot or a quick reply's row sits in the row's line (`beside`), spaced by the row; a table row's action
   cell sets right over the cells' left; a quick reply is a row, its words then its Change and Archive at the row's
   end, beneath them where the row is too narrow, and Archive's question across the row; the line that fills
   (`ProgressLine`) takes its height, track, ends and fills from `--meter-*`, which the console sets to the redesign's
   6 px meter on the faint line, navy, brass behind, gilt in the dark (brass behind there too, as drawn).

## Consequences

- A technician's kit short for booked visits takes the notice with the four-week need it reads (the screen-gaps
  change).
- Tests: `test/dom/ops-technician-hours.test.ts`, `test/dom/ops-words.test.ts` (a place of its own for each line),
  `test/node/apps/ops/activity-sentences.test.ts`, `e2e/ops/words.e2e.ts`, `e2e/ops/technicians-kit-leave.e2e.ts`
  (part of one day), `e2e/ops/settings-discount-codes.e2e.ts` (a batch's boxes), and the screens' own e2e.
