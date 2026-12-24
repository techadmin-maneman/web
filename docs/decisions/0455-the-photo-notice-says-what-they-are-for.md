# 0455. The photo notice says what visit photos are for

- Status: accepted, on the owner's approval of the words on 24 December 2026
- Date: 2026-12-25
- Topic: Privacy and accounts
- Amends [0219](0219-one-line-consents.md), point 3: the referral card's current notice is `photos-referral-cards-v4`

## Context

The photos section of /notices said that only the client and their technician see the visit photos. Our office staff see them
too, on the client's record in the console. The app said the same on four of its screens.

## Decision

1. **The section's first row says what the photos are for, and no more**: "Visit photos: Five angles at every visit, for your
   record." Its other rows keep their words.
2. **The referral card's line keeps its words and takes a new version,** `photos-referral-cards-v4`, which records the section
   as it now stands.
3. **`photos-referral-cards-v3` keeps the words it was shown with**, written out in `src/config/notice-sections-before.ts`.
4. **A yes given under v3 stands.** Nobody is asked again: their cards stay on and their invite still names them
   (`NAMING_NOTICES` holds both). The ledger keeps v3 against it, and the next switch is recorded under v4.
5. **The app says who sees them**: "Only you and our team", on Photos, on Photos with none yet, on a past visit, in Profile and
   on the review before a booking is paid for. These lines agree to nothing, so they take no version.

## Consequences

- No other notice links to the photos section, so none takes a new version.
- Who can open the photos is as it was.
- Tests: `test/worker/privacy/notices.test.ts`, `test/worker/app/client-consents.test.ts`,
  `test/node/apps/app/client-copy.test.ts`.
