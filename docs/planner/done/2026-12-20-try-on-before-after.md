# Try-on before and after on the console profile

- **Asked:** "Try-on before and after on the console profile" (the heading of ask 39 in the owner's tech plan for the
  week of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

A person's profile in the console shows each of their try-ons as a before and after pair, side by side, with its date
and the stage and colour chosen. Only try-ons claimed with their proved number show, as in the client app, through
short-lived signed links. Every role that can open the profile sees them, and a deleted image shows as deleted.

## Now

- A try-on's photo and look are stored per job (`tryon_jobs`, `migrations/0003_tryon.sql`).
- The client app's Photos tab shows a client their own photo and look (`src/domain/try-on/client-try-ons.ts`,
  `apps/app/src/photos/TryOnGroup.tsx`, ADR 0082), only where the try-on was claimed with their proved number.
- No console or technician app screen shows a try-on; the console's Photos tab is `apps/ops/src/clients/Photos.tsx`.
- What is kept follows ADR 0084: the small before copy until they ask us to delete it, and the look until their first
  fit is photographed; a non-client's look goes with the results bucket's 30-day rule.

## Change

- The one profile page from ask 7 shows each of the person's try-ons as a before and after pair, side by side, with its
  date and the stage and colour chosen.
- Same claim rule as the app: a try-on not tied to their proved number is not shown.
- Try-on images follow ADR 0031 as staff photos do (`src/routes/ops/client-photos.ts`): an audit entry through the
  photo-view logging (`logPhotoView`) before any image is served, the same `clientInReach` check, and the Growth-lead
  rule. If short-lived signed links are kept, they are minted only after the logged opening, scoped to that person's
  try-ons.
- Shown to every role that can open that profile; an image already deleted shows as deleted.
- Built from: "Person's page, Photos tab | Before-and-after pair per try-on" (the plan's screen by screen row for ask
  39). New parts first: a console before-and-after pair built on `Compare` (`packages/ui/Compare.tsx`) goes into
  `packages/ui` and `/_kit`, in the light and dark themes, before any screen uses it.

## Not in scope

- Showing try-ons in the technician app.
- Changing what is kept or for how long (ADR 0084).

## Done when

- A test person with a claimed try-on shows the pair on their profile.
- A try-on claimed without a proved number shows nothing.
- A deleted look shows as deleted.
- Opening a try-on writes the audit row before any image is served; a staff member out of reach is refused.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 39 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Try-on before and after on the console profile"
2. Said back: the console profile shows each try-on claimed with the person's proved number as a before and after
   pair, with its date, stage and colour, through short-lived links, to every role that can open the profile. A
   deleted image shows as deleted. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech
   plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 5 of the plan, with asks 7 and 21; needs nothing first. Each try-on is also a line on ask 7's
  Timeline.
