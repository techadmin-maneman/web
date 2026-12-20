# The same person on both pages, and #1126's carry-over fixes

- **Asked:** "every reviewer should-fix goes into the NEXT PR" (rulings of 20 December 2026)
- **Area:** console, technician app, API
- **Size:** M

## Means

"Possibly the same person" stays on both records' pages after one of the two becomes a client, reversing #1126 and
ADR 0419's "on neither once one is". Every small should-fix #1126's reviewers left lands in the same pull request: the
closed payment link on the technician's Closed screen and in the activity log, the same-person notice link, and an
index. The two People-figure fixes go with the campaign link People ticket (ask 1), which rebuilds that figure.

## Now

- `src/domain/clients/number-checked.ts`, `sameAsSql`: names the other record only while neither is a client
  (`p.client_since IS NULL`, `other.client_since IS NULL`); its comment says so.
  `docs/decisions/0419-a-number-not-checked.md`, decision 2: "while neither of the two is a client yet: once one is,
  both pages stop saying it". `test/worker/clients/number-checked.test.ts` holds that: "is nobody, on either page,
  once %s is a client". `e2e/ops/number-checked.e2e.ts` draws the tags.
- The technician's Closed screen (`apps/tech/src/steps/ClosedParts.tsx`, `PaymentLink`) learns a link has closed only
  from a Resend answer, in its own state: back on the screen after navigating away, it shows "not paid" with Resend
  again. The job read (`src/domain/field/job-card.ts`, `SELECT short_url, paid_at FROM payment_links`;
  `src/routes/tech/jobs.schemas.ts`, `payment_link`) carries no closed state.
- In the same part, the status line mounts only once something is said and is keyed by what it says
  (`key={said}`, `role="status"`, `ref={line}`), so a line that stays the same is not announced again.
- The activity log says "sent a payment link again" and "texted the payment link again to {name}"
  (`apps/ops/src/content/activity-sentences.ts`, `POST /api/payment-links/{id}/resend` and
  `POST /api/tech/jobs/{id}/payment-link/resend`) for every resend, a closed one that sent nothing included.
- A resend counts a link closed only when its close time has passed (`src/domain/money/payment-links.ts`, `resendLink`);
  one with no close time answers "unavailable". The Tasks board counts it closed by
  `COALESCE(l.closes_at <= ?2, l.sent_at <= ?1)` (`src/domain/ops/task-queues.ts`, `payment_owed`).
- The same-person notice on a client's page (`apps/ops/src/clients/ClientHead.tsx`, `SameAs`) links the other record
  with `textLinkLook({ inline: true })`, its words joined at both ends by `joinedEnds`, defined in that file; no
  `overflow-wrap`, so a very long two-word name can run past the notice at 360 px. `formLine`, the shared helper of the
  same kind, is in `packages/web-kit/kept-whole.ts`, tested in `test/node/packages/web-kit-formats.test.ts`.
- `touches` has `touches_by_link (link_id)` and `touches_by_person (person_id, at)`
  (`migrations/0227_attribution.sql`), none on `(link_id, person_id)`.

## Change

1. Same person on both pages: drop both client exclusions from `sameAsSql`, reword its comment, and amend ADR 0419
   decision 2 (and its Status line) to say it stays on both pages after one becomes a client. Turn the test case
   "is nobody, on either page, once %s is a client" into one that names the pair on both pages. On a lead's page a
   Growth login sees the same-person notice without the client's name or link once the other record is a client
   (ask 7's rule that Growth sees leads only).
2. The technician's job read carries a link's closed state, by the board's rule (item 9), and `PaymentLink` starts from
   it, so Closed keeps "Closed · not paid" and no Resend after navigating away and back.
3. The activity line for a resend that sends nothing says nothing was sent, in both sentences.
4. `PaymentLink`'s status line stays mounted, with its ref keyed on `closed`, so screen readers announce every change.
5. `overflow-wrap` on the same-person notice link; a picture at 360 px with a long two-word name.
6. Move `joinedEnds` beside `formLine` in `packages/web-kit/kept-whole.ts`, with tests in
   `test/node/packages/web-kit-formats.test.ts`.
7. The notice link's inline look (the 15 December round-1 note said "notice link inline look"); it uses
   `textLinkLook({ inline: true })` today: confirm on pictures at 1440 and 390 px and change only if it does not read
   inline.
8. Realistic invented data in this pull request's pictures (no real names, numbers or links).
9. "Closed" follows the board's rule wherever a resend or the job read decides it.
10. An index on `touches(link_id, person_id)`, in a new migration.

## Not in scope

- The merge rule, `SENSITIVE_PATHS` and the planner's skills: the ticket "carry-over planner tooling", 20 December 2026.
- The People figure's tap width and its count against the list it opens: the ticket "campaign link people" (ask 1)
  takes both, since it rebuilds that figure.
- Any other change to the tags, chats, campaign links or closed links beyond these items.

## Done when

1. `test/worker/clients/number-checked.test.ts` names the pair on both pages once either is a client, and fails with the
   exclusions put back; ADR 0419 decision 2 reads so; `e2e/ops/number-checked.e2e.ts` passes. A test shows a Growth
   login on the lead's page gets the notice with no client name or link once the other record is a client.
2. `e2e/tech/closed.e2e.ts`: a link found closed still shows "Closed · not paid" and no Resend after leaving Closed and
   coming back; a worker test shows the job read's closed state.
3. `test/node/apps/ops/activity-sentences.test.ts` holds the wording for a resend that sent nothing.
4. `e2e/tech/closed.e2e.ts`: the status line is in the page before the tap and announces each outcome.
5. A picture at 360 px: a very long two-word name wraps inside the notice.
6. `test/node/packages/web-kit-formats.test.ts` tests `joinedEnds`; `apps/ops/src/clients/ClientHead.tsx` imports it.
7. Pictures at 1440 and 390 px show the notice link reading inline; its look is changed only if it did not.
8. The pictures' data is invented and reads as real use.
9. `test/worker/money/payment-link-edges.test.ts`: a link with no close time sent past the board's cut-off answers
   "closed" on resend, as the board shows it.
10. The migration adds the index; `npm run db:local` and `npm run gen` run clean.

## Questions asked

1. Ruled by the owner on 20 December 2026 (the 20 December rulings, items 1 and 3): item 1,
   "Possibly the same person" stays on both pages after one record becomes a client; item 3, #1126's should-fixes go in
   the next pull request. **Answer:** "every reviewer should-fix goes into the NEXT PR"
2. Said back: one pull request keeps the same-person tag on both pages after either becomes a client, and lands
   #1126's should-fixes other than the two on the People figure. Is that right? **Answer:** "Yes, PRs 1 and 2" (20
   December 2026)

## Open

- Items 1 and 10 touch `src/domain/clients/number-checked` and `migrations/`, both held paths: the pull request
  waits for the owner's `reviewed` label. Item 10 is a schema change: the worker's plan names the migration before
  writing it.
- Item 7's look stays `textLinkLook({ inline: true })` unless the pictures show it does not read inline; say the
  choice in the description.
- Default (from ask 7's rule that Growth sees leads only): on a lead's page a Growth login sees the same-person notice
  without the client's name or link once the other record is a client. The worker confirms it with the owner.
- Build order: PR 2 of the plan; needs nothing first. PR 9 (campaign link people) needs it merged, for the
  `touches(link_id, person_id)` index.
