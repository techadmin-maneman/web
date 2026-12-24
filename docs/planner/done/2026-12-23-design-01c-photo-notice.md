# Who sees a client's photos, said right in five places

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 1, part c
- **Area:** app, site
- **Size:** S
- **Needs first:** 1 (the ten faults), and the owner's yes to one line of the photo notice, written in `HANDOFF.md`
- **May change what a person sees:** five lines of words, below. No layout change.

## Means

The customer app and the website's notices page say what is true of a client's photos: the app who can open them, the notices page that they are taken for the record. The notice a client agrees to when they put photos on a referral card gets a new version, and every yes given before it still stands.

## Now

- Four lines in the app: `apps/app/src/content/photos.ts:10`, `apps/app/src/content/visits.ts:57`, `apps/app/src/content/common.ts:194` and `apps/app/src/content/profile.ts:12` (read by Profile and, through `apps/app/src/content/booking.ts:248`, by the review).
- One on the site's notices page: `src/config/notice-sections.ts:57`.
- That section is recorded with `photos-referral-cards-v3` (`src/config/notices.ts:408`, current at `:465`). A published version's words never change, so new words take a new version.

**Drawings**

- The exact lines in the app, on Photos, a visit and the review.

**Start from**

- `src/config/notices.ts:380-475`, `src/config/notice-sections.ts:52-75`, `src/config/try-on-notice-before.ts`
- `docs/decisions/0416-the-try-on-notice-tells-of-a-call.md`, `docs/decisions/0219-one-line-consents.md`
- The four content files above

## Change

1. **The app's four lines:**
   - `photos.ts:10`: "Only you and our team see these."
   - `visits.ts:57`: "Only you and our team see these photos."
   - `common.ts:194`: "Only you and our team see them." This is also a row of `words/customer-app.json`, which ticket 3 left for this one.
   - `profile.ts:12`: "Photos at every visit: five angles, for your record. Only you and our team see them."
2. **The rows as they stand today.** `notice-sections-before.ts` in `src/config/` (new): `PHOTOS_ROWS_V3`, the four rows of the photos section written out as "label: words", as `src/config/try-on-notice-before.ts` does for the try-on.
3. **The new version.** `src/config/notices.ts:408`: `photos-referral-cards-v3` becomes `wasShown(…, PHOTOS_ROWS_V3)`, its line unchanged. After it, add `oneLine("photos-referral-cards-v4", "photos_referral_cards", …)` with the same line.
4. **The current one.** `src/config/notices.ts:465`: `CURRENT_NOTICE.photos_referral_cards` becomes `photos-referral-cards-v4`.
5. **The notices page.** `src/config/notice-sections.ts:57`: "Five angles at every visit, for your record."
6. **What does not change.** No other notice version links to that section. A yes given under v3 stays a yes: the ledger keeps v3 against it, and `NAMING_NOTICES` holds both.
7. **A decision record** that amends 0219, in the shape of 0416, with the next free number at the time. Run `npm run adr-index`.

## Not in scope

- Any other row of the notices page, any other notice, and any other word on the site.
- Asking clients to agree again.
- Who can open the photos.
- The designs in `design/`, which keep the old line.

## Done when

- At 390 px: Photos, a past visit, Photos with none yet, Profile and the review each say "our team". The notices page says the first sentence alone, at 390 and 1440 px.
- A client who switches cards on is recorded under v4. One who did so under v3 is still on.
- The description says "No layout change", gives the five lines, and shows today beside the new for each.

**Checks by name**

- `test/node/apps/app/client-copy.test.ts`: no line in the app's content says "you and your technician" (new check).
- `test/worker/privacy/notices.test.ts:144`: add "photos-referral-cards-v3" to the list as a literal. New: v3 keeps its words, and v4 differs in the one row.
- `test/worker/app/client-consents.test.ts:71, 72, 113`: v4.
- Run: `test/node/front-ends/app-consent-lines.test.ts`, `test/node/tooling/adr-index.test.ts`, `test/worker/privacy/booking-consents.test.ts`.

## Questions asked

1. May "Keep held" become "Refuse", and the photo line become "Only you and our team see them"? **Answer:** "ok with both"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

3. The line of the notice: "Five angles at every visit, for your record. Only you and our team see them."? **Answer:** "For photo notice, keep only the first line"

## Open

- `src/config/notices` is in `SENSITIVE_PATHS`, so the pull request waits for the `reviewed` label.
