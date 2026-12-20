# Own-patch clients get their own list, messages and path to existing customer

- **Asked:** "Existing patch users get their own flow" (the heading of ask 11 in the owner's tech plan for the week of
  21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, technician app, WhatsApp, API
- **Size:** L

## Means

People who wear another brand's hair patch get a console list of their own and their own WhatsApp messages before
their first own-patch service. From that first service on they are existing customers, with service reminders,
renewals and replacements like our fitted clients, and the technician records their hair profile and hair patch
details at that service.

## Now

- ADR 0406 (`docs/decisions/0406-service-your-own-patch.md`) sells "Service, your own patch" (tier `own_patch`, one
  hour) to people we haven't fitted, paid by link before booking. Point 2 of that ADR says the service makes nobody a
  fitted client, so they stay out of client flows.
- Before the visit they get the payment link, the standard "service visit" booking confirmation and day-before
  reminder; after it, no care message (`src/config/message-templates.ts`).
- No field exists for a hair patch from another brand, and the hair profile is never taken at this visit
  (`PROFILE_STEP` in `src/policy/in-job-steps.ts`).

## Change

- A console list, "Own hair patch clients", of everyone marked as wearing another brand's hair patch: marked by ops on
  the
  profile, by the technician at a demo (ask 24), or by booking the own-patch service. Columns: name, number, city,
  hair patch brand, added, own-patch services done, last service, next due, stage. Filters by city and stage; each row
  opens the profile. The list route is `inOwnPlaces("clients_care", "view")`, as `GET /api/clients`;
  Growth sees it as Care does (the owner, 20 December 2026: "growth should have access to everything"). It is a filter in both Leads and Clients, not
  a list or a menu entry of its own: they are in Leads until we first service their hair patch, then in Clients (the owner,
  20 December 2026).
- Before their first own-patch service they get their own WhatsApp messages instead of the demo ones: a welcome when
  they are marked, offering the own-patch service with a link to book (no price); one nudge if nothing is booked,
  after a number of days ops set (3 to start); a booking confirmation and day-before reminder that name the own-patch
  service; and a care message 3 hours after it. The welcome and the nudge need the same consent as the demo messages
  they replace (`src/policy/consents.ts`), re-checked at send time. These are new templates, worded with the owner and
  written in PR 4's batch, listed in `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) until MSG91 approves
  them; this pull request builds their sending.
- From that first service on, they are existing customers: service reminders, renewals and the same replacement flow
  as our fitted clients. The technician records the hair profile and their hair patch's details (brand, base, size,
  attachment, age) at that first service, and the visit can't close without them. This reverses ADR 0406 point 2.
- Built from: "Own-patch clients list in the Clients group | List page; row opens the person; Mark own patch opens a
  `FormDrawer`" (the plan's screen by screen row for ask 11). Its words follow ask 41's rule (`docs/glossary.md`): the
  list is "Own hair patch clients" and the button "Mark own hair patch".

- Changed by the owner as the designs were approved (20 December 2026): "Replace due" is worked out from the type and
  the month fitted, never typed; the size and tape or glue stay in the hair profile; Leads has Last service and Next due,
  without Services done; an overdue Next due in Leads raises a task, by the same rule as a client's At-risk task; and
  clients see another brand's hair patch in their app.

## Not in scope

- A price in any own-patch message.
- Turning a demo into an own-patch service at the visit: ask 24. Tests of the regular service flow: ask 25. When lead
  status ends: ask 29. All in the same pull request.
- Stored keys such as `own_patch`.

## Done when

- A test client moves from the list through the new messages and a first own-patch service into reminders and
  replacements.
- Closing that first own-patch visit without the hair profile and hair patch details is refused.
- A person without the demo messages' consent, or who sent STOP, gets no welcome and no nudge.
- A Growth login sees an own-patch person, as a lead and as a client.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 11 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Existing patch users get their own flow"
2. Said back: people marked as wearing another brand's hair patch appear on an Own-patch clients list and get their own
   welcome, nudge, booking and care messages. Their first own-patch service, where the technician must record the hair
   profile and hair patch details, makes them existing customers. Is that right? **Answer:** the owner approved the
   whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 6 of the plan, with asks 24, 25 and 29 (ask 30 needs no change, being covered by asks 11 and 25);
  needs PRs 4 and 5 merged first. PR 7 needs this one.
- The new own-patch templates are worded with the owner and written in PR 4's batch, with those of asks 14, 28 and 41,
  listed in `AWAITING_APPROVAL`; PR 4's description hands the owner the list to submit to MSG91. Approval and the
  switch are a release step for the owner.
