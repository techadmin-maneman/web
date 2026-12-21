# 0428. A client's own service interval

- Status: accepted, on the owner's approval of the drawings on 20 December 2026
- Date: 2026-12-21
- Topic: Booking and visits
- Amends [0211](0211-packages.md): how often a client's service visit falls due is their own days where set, before
  their package's

## Context

How often a service visit falls due came only from the package. Some clients need theirs sooner or later than the
package says, and nothing could hold that for one of them.

## Decision

1. **Their own days, 7 to 90.** `people.service_every_days` holds them; null follows the package. The limits are the
   package's own (`SERVICE_EVERY_DAYS`, src/policy/packages.ts).
2. **Read wherever the interval is read.** `everyDaysSql` (src/domain/booking/packages.ts) takes the client's days before
   their package's, so the next-service offer and reminder, the At-risk task, the client's stage, their hair patch card
   and analytics all follow them. Reads across every client widen their range to take in the clients' own days.
3. **Who sets them.** Ops on the client's page, on the hair patch card under Next due, left empty to follow the package;
   the technician at the close of a service visit, as days from now. Each change is audited, and only where it is one.
4. **A visit already booked does not move** when the days change; the next one is offered from the new days.

## Consequences

- A client at 7 days is reached by the reminder's sweep, which reads the least and most days across packages and clients.
