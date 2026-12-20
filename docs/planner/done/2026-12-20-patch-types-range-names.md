# A person's current hair patch type named after our range

- **Asked:** "Current patch types named after our range" (the heading of ask 40 in the owner's tech plan for the week of
  21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, API
- **Size:** M

## Means

Wherever a person's current hair patch type is asked or shown, the choices read Essential, Active, Natural, Celebrity
and Others, with None and Not known kept. Each range name maps to the stored type it matches, so saved records keep
their meaning, and Others is a new stored type with its own months so its call still comes up.

## Now

- The Current patch card on a person's page asks for a "Type" of None, French lace, Mono, Silk, Skin or Not known
  (`src/config/patch-kinds.ts`, ADR 0407).
- The same names show when a lead's contact is logged ("Patch now"), on the call task ("French lace, ends Jan 2027")
  and in Settings, where ops set how many months each type lasts (`patch_wear`: 6, 8, 6 and 4 months,
  `src/policy/current-patch.ts`).
- The site names our range Essential (mono), Active (French lace), Natural (silk over lace) and Celebrity (thin skin)
  (`site/src/content/hair-systems.ts`).

## Change

- The choices read Essential, Active, Natural, Celebrity and Others, with None and Not known kept for someone who wears
  nothing or can't say.
- Each range name maps to the stored type it matches (`mono`, `french_lace`, `silk`, `skin`), so records already saved
  keep their meaning.
- Others is a new stored type, `other`, with its own months in `patch_wear` (6 to start), so its call still comes up.
- Every place that shows the type uses the new names, Settings included.

## Not in scope

- Renaming the stored types already saved.
- The site's range pages.
- The words "Current patch" and "Patch now" themselves: ask 41, in the same pull request.

## Done when

- The card, the logged contact, the call task and Settings all show the range names.
- A saved French lace record reads Active.
- An Others record gets a call date from its months.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 40 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Current patch types named after our range"
2. Said back: the type choices read Essential, Active, Natural, Celebrity and Others, plus None and Not known, each
   range
   name kept on the stored type it matches. Others is a new type with its own months, 6 to start. Is that right?
   **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a time"
   (20 December 2026)

## Open

- Build order: PR 4 of the plan, with asks 14, 28 and 41; needs nothing first.
- A bare "Active" type can stand beside the client stage "Active" on the same page (`apps/ops/src/content/clients.ts`),
  and the console elsewhere writes "Mane Man Active" (`apps/ops/src/content/campaign-links.ts`). The worker confirms
  with the owner which form the type takes before building.
