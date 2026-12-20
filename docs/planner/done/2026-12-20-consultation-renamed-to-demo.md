# Consultation renamed to demo in every word people read

- **Asked:** "Consultation renamed to demo" (the heading of ask 14 in the owner's tech plan for the week of 21 December
  2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** site, client app, technician app, console, WhatsApp
- **Size:** L

## Means

Every word a client, technician or ops person reads says "demo" instead of "consultation", and "demo and fit" for the
one visit. Code names stay, so no data moves. Site addresses that say consultation redirect, and changed WhatsApp
templates go to MSG91 as new versions.

## Now

- About 1,300 mentions of "consultation" across `site/src` (277), `apps/app` (233), `apps/ops` (280), `apps/tech`
  (169) and `src/config` (318), as the plan counted them at b991266.
- WhatsApp templates carry it, such as `consultation_booked_v1` and the "consultation and fit" templates
  (`src/config/message-templates.ts`, Hindi in `src/config/hindi-templates.ts`).
- The code's visit type is `consultation`, and `docs/glossary.md` names the visit "consultation" ("Consultation and
  fit" for the one visit).

## Change

- Every word a client, technician or ops person reads says "demo"; "demo and fit" for the one visit.
- Internal code names (the `consultation` visit type, table columns) stay, so there is no data migration.
- Site URLs that say consultation get 301 redirects.
- Changed templates are written as new versions and listed in `AWAITING_APPROVAL` (`src/config/approved-templates.ts`)
  so nothing sends them before approval; the list to submit to MSG91 goes to the owner in the PR description.
- Update `docs/glossary.md`: add a demo row, and rewrite the first-fit line that says "Consultation and fit" stays the
  one-visit name.

## Not in scope

- Renaming the `consultation` visit type, table columns or any stored data.
- Other wording changes: "hair patch" is ask 41, the technician's name on WhatsApp ask 28.

## Done when

- A search of shown text finds no "consultation".
- Old site URLs that said consultation redirect with a 301.
- The changed templates are written, listed in `AWAITING_APPROVAL` so none sends before approval, and the list to submit
  to MSG91 is in the PR description; approval and the switch are a release step for the owner.
- `docs/glossary.md` has a demo row and no longer says "Consultation and fit" stays the one-visit name.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 14 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Consultation renamed to demo"
2. Said back: everything a client, technician or ops person reads says "demo" ("demo and fit" for the one visit), while
   code names and data stay. Old site URLs redirect and changed templates go to MSG91 as new versions. Is that right?
   **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time"
   (20 December 2026)

## Open

- Build order: PR 4 of the plan, with asks 28, 40 and 41; needs nothing first.
- The changed templates' batch is in PR 4's one batch, with those of asks 28 and 41 and the own-patch messages of ask 11
  (PR 6): written, listed in `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) so nothing sends them before
  approval, and handed to the owner as a list to submit in the PR description (a worker cannot change vendor settings,
  `.claude/skills/pr/SKILL.md`).
- Glossary row: demo | The free first visit, shown as "Demo" ("Demo and fit" for the one visit); the code keeps
  `consultation` | `docs/glossary.md`; `apps/app/src/content/booking.ts`
