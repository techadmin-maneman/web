# 0278. A technician in training takes no visits

- Status: accepted, on the owner's ruling of 18 November 2026; point 1 amended on the owner's ruling of 1 December 2026
- Date: 2026-11-18
- Topic: Booking and visits
- Amends [0119](0119-blackouts-by-city-and-trained-fitters.md)

## Context

Training was one flag, `fits_trained`, which kept first fits and replacements from a technician not trained to fit
(ADR 0119). A technician added today could be given consultations and service visits at once, with no training at all.

## Decision

1. **Training is a state.** `technicians.training_end_date` holds the day ops expect a technician's training to end;
   null for one never in training, or once ops clear it. Ops set it when they add a technician, or later. A technician
   is in training through that day and out of it from the next, with nobody marking it done; clearing the date ends it
   at once (`src/policy/training.ts`). A visit is judged on its own day: booking on the first day offered, the evening
   lock on the day it plans, a move on the day it lands, and the dispatch board each day it draws, so a technician whose
   training ends today takes tomorrow's visits. Serving a city, its launch checks and the alert of a city with nobody
   judge on today. Until 1 December 2026 training ended only when ops cleared it, and a day passed still held the first
   technician in production out of Gurgaon's launch.
2. **In training, no visit of any kind.** Booking offers no slot of theirs, the dispatch board offers them no job, and
   a move onto them is refused (`in_training`). A visit already theirs stays theirs, as a moved visit keeps its own
   technician.
3. **The console shows the day** on their record's head, and on their details, where it is changed.
4. **A city's readiness counts trained technicians only** (ADR 0221): a city whose only technicians are in training
   is not ready to launch.
5. Trained to fit stays apart: a technician out of training takes first fits only once trained to fit as well.

## Consequences

- A technician added with no training date takes visits at once, as before: ops give the date to one who needs it.
