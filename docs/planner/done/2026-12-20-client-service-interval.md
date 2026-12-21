# A client's own service interval

- **Asked:** "A client's own service interval" (the heading of ask 31 in the owner's tech plan for the week of 21
  December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, technician app, API
- **Size:** M

## Means

A client can have their own number of days between service visits, 7 to 90, set by ops on the profile or by the
technician at the close of a service visit. It overrides the package everywhere the interval is read, and each change
is audited.

## Now

- The interval comes only from the package: `everyDaysSql` in `src/domain/booking/packages.ts` takes the package's
  days, then the standard tier's, then 30.
- 7 to 90 days are allowed (`SERVICE_EVERY_DAYS` in `src/policy/packages.ts`).

## Change

- A new nullable `people.service_every_days` (7 to 90).
- Ops set it on the client's profile; the technician sets it at the close of a service visit.
- It overrides the package everywhere `everyDaysSql` is read: the next-service offer and reminder, the At-risk task,
  client stage and analytics.
- Each change is audited.
- Built from: "Person's page | `EditableRow` (birth year, service interval, city); tech app fields in the visit's
  steps" (the plan's screen by screen row for asks 21, 31 and 8).

## Not in scope

- Changing a package's own days or their limits.

## Done when

- A client set to 15 days gets the next-service offer, the reminder and the At-risk task at 15 days.
- The audit log shows who set it.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 31 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "A client's own service interval"
2. Said back: a client may have their own service interval of 7 to 90 days, set by ops on the profile or by the
   technician at a service visit's close, which overrides the package for the offer, reminder, At-risk task, stage and
   analytics. Each change is audited. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech
   plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 7 of the plan, with asks 36 and 38; needs PR 6 merged first.
