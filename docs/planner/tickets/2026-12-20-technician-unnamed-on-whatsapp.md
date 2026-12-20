# The technician is never named on WhatsApp

- **Asked:** "Technician never named on WhatsApp" (the heading of ask 28 in the owner's tech plan for the week of 21
  December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** WhatsApp
- **Size:** M

## Means

No WhatsApp message names the technician: every one says "your technician", in Hindi too. Templates where the name
starts a sentence are re-worded and re-approved, so this ships with PR 4's batch of templates.

## Now

- `{{5}}` in `src/config/message-templates.ts` carries the technician's first name in booking confirmations,
  `visit_reminder`, `visit_moved`, `move_proposed` (`{{6}}`), arrived, on the way, at the gate, running late, every
  no-show message and `consultation_soon`.
- Only a draft technician is hidden today (`src/domain/messages/visit-message-text.ts`, lines 168 to 170, ADR 0290);
  the Hindi stand-in for an unnamed technician is `unnamedTechnician` (`src/policy/hindi-messages.ts`).
- The move proposal reads the technician's name with no draft check
  (`src/domain/messages/move-proposal-text.ts`, line 42), so it names a draft technician today.

## Change

- Every message says "your technician", Hindi too (`unnamedTechnician`).
- Where `{{5}}` starts a sentence the template is re-worded as a new version in PR 4's batch, listed in
  `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) so nothing sends them before approval; the list to submit to
  MSG91 goes to the owner in the PR description.

## Not in scope

- The technician's name in the client app, the console or the technician app.
- Any other change to the templates' wording.

## Done when

- A test renders every template with a technician assigned and finds no technician name in any of them.
- That test covers `move_proposed`, which names a draft technician today.
- The re-worded templates are written, listed in `AWAITING_APPROVAL` so none sends before approval, and the list to
  submit to MSG91 is in the PR description; approval and the switch are a release step for the owner.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 28 of the tech plan for the week
   of 21 December 2026. **Answer (the plan's heading for the ask):** "Technician never named on WhatsApp"
2. Said back: every WhatsApp message says "your technician", in English and Hindi, and never the technician's name,
   the move proposal included. Templates where the name starts a sentence are re-worded and re-approved with PR 4's
   batch. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a
   time" (20 December 2026)

## Open

- Build order: PR 4 of the plan, with asks 14, 40 and 41; needs nothing first.
- The re-worded templates' batch is in PR 4's one batch, with those of asks 14 and 41 and the own-patch messages of ask
  11 (PR 6): written, listed in `AWAITING_APPROVAL` (`src/config/approved-templates.ts`) so nothing sends them before
  approval, and handed to the owner as a list to submit in the PR description (a worker cannot change vendor settings,
  `.claude/skills/pr/SKILL.md`).
