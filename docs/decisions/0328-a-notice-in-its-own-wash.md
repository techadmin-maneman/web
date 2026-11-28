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
   words say it all; the icon is the eye's. It replaces the plain line at Purchasing's letterhead (information),
   Technician pay's technicians with no grade, Packages not yet sold, Words' changes not published (the amber with
   the ringed i, as drawn) and the supply plan's lead times past the forecast (warning). Its icons are the redesign's
   own glyphs, drawn in `Notice` itself.
2. **One empty state in the console**: `EmptyState`'s panel and record looks are the redesign's ringed tick in a 44 px
   circle, what there is none of as a semibold title, why beneath where it says, and the way to add the first beneath
   that, at the middle. Only the console draws those looks; the client app's page look is unchanged.
3. **Every option in view.** A choice no longer hides the fields of the other way: the field typed in chooses its way.
   - A technician's working hours: the days and times show beside "Their city's hours"; a day or a time changed is
     their own week, and ticking the city's hours again keeps what was typed.
   - A discount code: the code box and the count box both show; typing a code makes one typed code, a count a batch.
     The cap shows for an amount off too, greyed, as it limits a percentage alone.
   - A technician's leave: the last day and the two times show together; a time typed is part of one day, a last day
     typed is whole days.
     The technician app's "Type it instead" under its camera is that app's fallback by its own design, so it is left.
4. **States as the redesign marks them**: a client's payment state, and a payment link's beside it, is a badge in
   Money's tones; "In the books" is words.
5. **Plain words**: the Care team's empty line is "No Care team yet. Add people on Staff."; Words names a place as
   "Top of the page, title", "Header, menu link 1", leaving a key's bare "label" or "text" off; Activity names staff by
   name in its sentences, and keeps the e-mail in its details and its download, where a person is matched.
6. **The shared look's loose ends**: an icon link-button's lit square is rounded as the button squares are; a Delete
   in a record's foot or a quick reply's row sits in the row's line (`beside`), spaced by the row; a table row's action
   cell sets right over the cells' left; a quick reply is a row, its words then its Change and Archive at the row's
   end, beneath them where the row is too narrow; the line that fills (`ProgressLine`) takes its height, track, ends
   and fills from `--meter-*`, which the console sets to the redesign's 6 px meter on the faint line, navy, brass
   behind, gilt in the dark.

## Consequences

- Purchasing, Technician pay, Packages, Words and the supply plan's notices are `Notice`; the Cities' "served, no
  technician" line and a technician's kit short for booked visits follow with their own changes.
- Tests: `test/dom/ops-technician-hours.test.ts`, `test/dom/ops-words.test.ts`,
  `test/node/apps/ops/activity-sentences.test.ts`, `e2e/ops/words.e2e.ts`, and the screens' own e2e.
