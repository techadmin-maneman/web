# 0102. The window times in the console

- Status: accepted, on the owner's rulings of 30 September and 1 October 2026 (ADR 0025, item 74; `docs/open-points.md`, item 158)
- Date: 2026-10-01
- Topic: Booking and visits
- Amends [0035](0035-window-slot-map.md), whose times were constants; [0088](0088-every-policy-in-the-console.md), which kept them in code

## Context

A day is eight half-slots, and the client books one of three windows, each the half-slots `WINDOW_SLOT_MAP` gives it (ADR 0035). The half-slots' start times and the windows' hours were constants, printed at build on the site, the app and the console. ADR 0088 kept them in code: a window moved without its half-slots would put a booked visit in another window, and the hours printed at build would go on promising the old ones (ADR 0025, item 74).

The owner ruled on 30 September 2026 that the window times become a console setting, every surface reads the hours from the API, and which half-slots each window has stays in code. Asked one at a time on 1 October 2026, the owner chose how a change takes effect: only after the furthest day a client can book and after the last visit already booked, so nothing booked or bookable moves. The site reads the hours from the API, and each service's length too.

A held booking keeps its half-slot's place in the day (`slot_holds.start_unit`), and its time is worked out from that place whenever it is read. A visit's window is worked out from its time, against the windows' hours. So a change of times on a day already booked would move its visits, and a change read against the wrong day would put a visit in another window.

## Decision

**What ops set.** The eight half-slot starts and the day's end, in India's time. The windows are read from them: the morning from its first half-slot's start to the afternoon's, the afternoon to the evening's, the evening to the day's end (`windowTimesOf`, `src/policy/slot-times.ts`). The starts must be in order, the day's end after them, all between 06:00 and 22:00.

**From a day, never before one that is booked or bookable.** A change applies from a day after the last a client can book in the app (today and the `horizon` setting, 45 days now), after the last visit booked or held, and after any change before it (`earliestAppliesFrom`). The write itself checks again that no change and no visit or hold is on or after its day, so two members of staff saving at once, or a visit booked in FSM meanwhile, cannot slip under it.

**Changes are kept for good.** `slot_times` (migration 0067) holds each change, its day, its times, who set it and when, and triggers refuse any update or delete. A day takes the change with the latest day on or before it, else the times in code (`src/config/scheduling.ts`, now the defaults). To undo one, ops set the old times again from a later day. Each change is audited in the same batch.

**Every read of a day's times is by that day.** `loadSlotSchedule` reads the table once per request or run, and `schedule.on(date)` and `schedule.at(instant)` give a day's times and where an instant falls by them. They are used by:

- a hold's start (`visitTimes`, `heldVisitTimes`);
- the clash check's half-slots and windows (`occupancy`);
- the dispatch board and a move;
- a visit's window in the client app, on the technician's card and in the next visit offered;
- the window a change's 24 hours count back from;
- the hours in a visit's WhatsApp message.

**The API says the hours.** Each window the app is offered carries its hours that day (`/api/availability`), and so does every answer that names a booked window: a hold, a visit and a move proposed for it, Home's consultation and the visit being booked, the site form's days (`/api/availability/public`) and its booking, and the dispatch board's blocks (`WindowHours`). Every surface writes them one way, "9 am–12 noon", "12–4 pm" (`src/lib/time-range.ts`), as the WhatsApp messages do. Ops read and set the times at `GET` and `POST /api/slot-times`. The CRM's `Booked_Window` pick-list names the window alone ("Afternoon"), since a pick-list's values are fixed in the org and cannot follow a setting.

**The console's section.** Settings › Window times (`apps/ops/src/settings/WindowTimes.tsx`) shows the windows in force and every change, and takes a change of the eight starts and the day's end from a day no earlier than the API's earliest, the windows it moves shown before it is sent. The site, the app and the console read every hour from the API. The site's prose says each kind's length as ops set it on its service: `/api/site-words` answers the lengths with the published words, the build makes them the length lines where no words were published for one (`scripts/lib/site-words.ts`), and staging's site is built again once they change (`.github/workflows/site-words.yml`); production's takes them with a release.

## Consequences

- Ops can change the day's times without a release, from a day well ahead. A client never sees a visit move under them.
- Changes accumulate. The table is read whole, so a change or two a year costs nothing.
- Tests: `test/node/policy/policy-slot-times.test.ts`, `test/worker/booking/slot-times.test.ts` and `test/worker/dispatch/ops-slot-times.test.ts`. The booking, dispatch, message and window tests now read the day's times.

## Amendment: the last change may be withdrawn

A change set for the wrong day could not be taken back, so the day before a correction ran on times nobody wanted.
The last change may now be withdrawn, from the console's Window times, while no visit is booked or held from its day:
nobody was offered its times. Migration 0185 narrows the trigger that kept every change to that rule; every other
change stays for good, and the audit log keeps who withdrew one (`slot_times.withdraw`).
Undo sets it again from the same day, which may be nearer than a new change's, as nothing has been booked from it since
([ADR 0478](0478-what-is-taken-off-is-put-back.md), item 8).
