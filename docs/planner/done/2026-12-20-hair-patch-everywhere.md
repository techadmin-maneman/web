# Say "hair patch" everywhere

- **Asked:** "Say 'hair patch' everywhere" (the heading of ask 41 in the owner's tech plan for the week of 21 December
  2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** console, technician app, client app, site, WhatsApp
- **Size:** M

## Means

Everything a person reads names the product "hair patch", never a bare "patch", "piece" or "system", in the console,
the technician app, the client app, the site and WhatsApp. Stored keys stay. The glossary test is extended so a bare
word fails and can't slip back.

## Now

- `docs/glossary.md` says the product is always "hair patch", never "patch", "system" or "piece" alone.
- The test that holds copy to it (`test/node/architecture/client-glossary.test.ts`, `HAIR_SYSTEM`, line 21) catches
  only "hair system", so a bare "patch" passes: about 85 lines, including the console's "Current patch" card and
  "Patch now" on the lead screens, activity lines, tasks and settings, "own patch" in the client app, and the site's
  referral pages, guides, terms, privacy policy and aftercare.
- The service named "Service, your own patch" is ops data (ADR 0406).

## Change

- Every bare "patch", "piece" or "system" naming the product that a person reads becomes "hair patch", in the console,
  technician app, client app, site and WhatsApp templates: "Current hair patch", "Hair patch now", "own hair patch".
  Stored keys such as `own_patch` stay. Changed templates are written as new versions in PR 4's batch and listed in
  `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) so nothing sends them before approval; the list to submit to
  MSG91 goes to the owner in the PR description.
- The terms, privacy policy and consent notices change at their next version, since a consent records the version its
  person saw.
- The service named "Service, your own patch" is ops data: ops rename it on the services page, which renames its Books
  item.
- The glossary test fails on a bare "patch", "piece" or "system" naming the product in any copy, so this can't slip
  back.

## Not in scope

- Stored keys and code names such as `own_patch`.
- Renaming the own-patch service in code: ops rename it as data.
- The current hair patch type names: ask 40, in the same pull request.

## Done when

- The extended glossary test passes across every app, the site and the templates.
- A bare "patch", "piece" or "system" naming the product in copy fails that test.
- The client page shows Current hair patch.
- The changed templates are written, listed in `AWAITING_APPROVAL` so none sends before approval, and the list to submit
  to MSG91 is in the PR description; approval and the switch are a release step for the owner.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 41 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Say 'hair patch' everywhere"
2. Said back: every bare "patch", "piece" or "system" a person reads becomes "hair patch" across the apps, site and
   templates, stored keys kept; legal pages change at their next version and ops rename the own-patch service. The
   glossary test is extended to fail a bare word. Is that right? **Answer:** the owner approved the whole plan:
   "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Build order: PR 4 of the plan, with asks 14, 28 and 40; needs nothing first.
- The changed templates' batch is in PR 4's one batch, with those of asks 14 and 28 and the own-patch messages of ask 11
  (PR 6): written, listed in `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) so nothing sends them before
  approval, and handed to the owner as a list to submit in the PR description (a worker cannot change vendor settings,
  `.claude/skills/pr/SKILL.md`).
