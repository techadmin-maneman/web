# 0330. Technicians and their pay, as the redesign draws them

- Status: accepted
- Date: 2026-11-29
- Topic: The ops console

## Context

The 25 November design-vs-built audit's screen gaps (its item B) found a technician's pages short of what the 22
November redesign draws. The roster had no grade and no state, read the period as its head line and hid who was
switched off behind a count. A technician's head missed where they live, their grade and the way onto the board; their
week started today, without each day's hours; their kit said nothing of what their booked visits need; and technician
pay showed only the kinds of visit a month happened to have.

## Decision

1. **The roster** shows each technician's **state**: in training, away on leave today, their kit short for the visits
   allotted ahead, or working, as a badge (`technicians/roster-status.tsx`). It shows their **grade** beside their city
   for those whose access gives grades, read from pay's own route as their details read it
   ([0307](0307-the-people-rulings.md)); nobody else sees one. Its head line says how many there are, "6 in Gurgaon",
   and the period its figures count sits beneath the table. Those switched off are named in a line, "1 technician, no
   longer taking visits", rather than by a count alone (`Apart`'s count is now optional).
2. **A technician's head** gives their phone, city, home area, grade (as above), training and start, with Call, Open on
   the board and Edit details at its right. The board's way moves there from above the week. The jobs figure reads
   "Jobs, last 90 days".
3. **Their week** runs Sunday to Saturday, this week's, each day's hours under its name: their own, Off, or their
   city's where they keep their city's every day.
4. **Their kit** says what the visits allotted ahead need beyond what it holds, from the stock demand's kits short
   ([0308](0308-the-inventory-screens-to-the-22-november-redesign.md)): a row short reads "Short by 17 strips", a notice
   above the kit names each item short and by how much, a count of an item can be asked for from its row, and a note
   says a hair system counts once it is scanned in. Only visits allotted at the evening's lock count, as the demand
   reads them; a kit's need where it is not short is not read, so there is no column of it.
5. **Technician pay** always shows consultations, first fits, service visits and replacements, a month with none of
   one reading 0; a consultation and fit in one visit and a no-show show where a month has them.

## Consequences

- Left, each with its reason: the roster's "This week" bar, which no route reads a load for; its own city filter,
  which the header's city does; its Last 90 days, kept.
- Tests: `e2e/ops/technician-pay.e2e.ts`, `e2e/ops/technicians.e2e.ts`, and the screens' own e2e.
