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

1. **The roster** shows each technician's **state**, as a badge (`technicians/roster-status.tsx`): in training until ops
   mark it done, whatever its date says, as booking reads it ([0278](0278-a-technician-in-training-takes-no-visits.md)); away on leave
   today; their kit short for the visits already allotted to them; or working. It shows their **grade** beside their
   city for those whose access gives grades, read from pay's own route ([0307](0307-the-people-rulings.md)): "No
   grade" in brass where pay has none, since they are not paid, and nothing where the technician is outside the
   person's reach for pay. Nobody else sees the column, and the read waits for whoami, so it is never asked of the API
   and refused. Its head line says how many there are, "6 in Gurgaon", and the period its figures count sits beneath
   the table. Those switched off fold apart under "Switched off", a line beneath naming how many ("1 technician, no
   longer taking visits"); `Apart` takes that line.
2. **A technician's head** gives their phone, city, home area (their address up to its city, which is beside it),
   grade (as above, "No grade" where pay has none), training and start, with Call, Open on
   the board (while they take visits, since the board lists no one else) and Edit details at its right. The board's
   way moves there from above the week. The jobs figure reads "Jobs, last 90 days", and "Kit short" counts the items
   their kit is short of, opening the Kit tab, in place of "Kit below zero", which the Kit tab's own count still says.
3. **Their week** runs Sunday to Saturday, this week's, each day's hours under its name: their own, Off, or their
   city's where they keep their city's every day. Today's name is in brass and says "today".
4. **Their kit** says what the visits already allotted to them need beyond what it holds now, so a movement just
   recorded counts, from the stock demand's kits short ([0308](0308-the-inventory-screens-to-the-22-november-redesign.md)).
   A row short reads "Short by 14 strips" and sorts by how much; an item the kit holds none of (a hair system, most of
   all) has a row at nothing, so it is named. A notice above the kit says each item short, hair systems counted
   together since their names are a product's whole spec: "Short for the visits already allotted: 14 tape strips; 1
   hair system." It names no window: only visits allotted at the evening's lock count, so it is for the days just
   ahead, whatever look-ahead the demand is set to. A read that fails says so, with Try again. A count of an item can
   be asked for from its row by those who may start one, where the kit has any on record to count against; the
   technician's name confirms it, and a refusal stays in the page. A note says a hair system counts once it is scanned
   in.
5. **Technician pay** always shows consultations, service visits, first fits and replacements, in the redesign's
   order, a month with none of one reading 0; a consultation and fit in one visit and a no-show follow where a month
   has them.

## Consequences

- Left, each with its reason: the roster's "This week" bar, which no route reads a load for; its own city filter,
  which the header's city does; its Last 90 days, kept; the kit's "Needed, next 4 weeks" column, since the demand reads
  a kit's need only where it is short.
- Tests: `e2e/ops/technicians-states.e2e.ts`, `e2e/ops/technician-pay.e2e.ts`, `e2e/ops/technicians.e2e.ts`, and the
  screens' own e2e.
