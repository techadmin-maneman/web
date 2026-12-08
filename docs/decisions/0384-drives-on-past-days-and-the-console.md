# 0384. The drive to a visit shows on past days, and on the console

- Status: accepted, on the owner's approval of 8 December 2026
- Date: 2026-12-08
- Topic: Field work
- Amends [0298](0298-past-weeks-on-schedule.md), decision 1: a past job also gives the minutes of the drive to it

## Context

The technician's app drew the drive before each job still to do. A job closed lost its drive, and a past week gave none,
so a technician looking back over a day could not see the driving in it. The console's Dispatch gave no drive on a day at
all: only Routes, from the week, gives Google's drive between two visits ([0120](0120-the-board-sees-the-road.md)).

## Decision

1. **A job closed keeps its drive** (`drivesTo`, `src/policy/next-job.ts`): its minutes and km, with no time to leave by,
   so no "time to leave" alert goes for it.
2. **`GET /api/tech/past-week` gives each job `drive_minutes`**, worked out as the day's list works it out
   (`src/domain/dispatch/day-drives.ts`): from the job before it, or from home for the day's first; null where the home
   has no pin. It gives no km, address or area, so a past week still says nothing of where a client lives but how long
   the drive was. The drive is to where the client lived at the visit, on the console too: measured to where they live
   now, the weeks of visits behind a technician would together tell them roughly where a client who has moved lives.
   The day's list, which also answers for yesterday, gives a day gone by no drive.
3. **Schedule draws it** before the job, hatched as today's are: "18 min drive" behind the technician, "18 min · leave
   9:12 am" ahead.
4. **The dispatch board gives each visit `drive_minutes`** (`src/domain/dispatch/board-drives.ts`), the same estimate, so
   ops and the technician see one number. The console says it on the Day view, on a phone's rows and in the visit's
   drawer: "24 min drive". The Day view also hatches the drive before its visit, and calls out one longer than the gap
   there: "24 min drive, 10 min gap". A visit drawn where a proposed move would take it says none, and nor does one nobody is on.

## Consequences

- The drive is our estimate today, at the pace learned now and from where the technician lives now; it is not what the
  drive took.
- A drive to an address with no place on the map is to its pincode's centre, as booking counts it (`drivenTo`,
  `src/domain/visits/visit-facts.ts`).
- A technician whose home has no pin has no drive to a day's first visit, on the console as in the app. On the console
  nor does one outside the cities the caller reaches, whose home is none of theirs to learn of.
- The board counts the visits whose technician is still a draft, which the app leaves out until the evening before, so
  the two may differ on a day not yet fixed.
- A board narrowed to a city counts the visits there alone, as Routes does. A technician takes visits in their own city
  ([0117](0117-a-technician-takes-visits-in-their-own-city.md)), so nothing is missed.
