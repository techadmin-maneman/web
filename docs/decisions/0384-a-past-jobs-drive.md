# 0384. A past job gives the drive to it

- Status: accepted
- Date: 2026-12-08
- Topic: Field work
- Amends [0298](0298-past-weeks-on-schedule.md), decision 1: a past job also gives the minutes of the drive to it

## Context

Schedule draws the drive before each job still to do. A job closed lost its drive, and a past week gave none, so a
technician looking back over a day could not see the driving in it. The owner asked for it on 8 December 2026.

## Decision

1. **A job closed keeps its drive** (`drivesTo`, `src/policy/next-job.ts`): its minutes and km, with no time to leave by,
   so no "time to leave" alert goes for it.
2. **`GET /api/tech/past-week` gives each job `drive_minutes`**, worked out as the day's list works it out
   (`src/domain/field/day-drives.ts`): from the job before it, or from home for the day's first; null where the home has
   no pin. It gives no km, address or area, so a past week still says nothing of where a client lives but how long the
   drive was.
3. **Schedule draws it** before the job, hatched as today's are: "18 min drive" behind the technician, "18 min · leave
   9:12 am" ahead.

## Consequences

- The drive is our estimate today, from the client's current address and the pace learned now; it is not what the drive
  took, and it changes if the client moves.
