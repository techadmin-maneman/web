# The Aftercare Policy says what the care guides and the care card say

- **Asked:** "keep the new aftercare policy and update the published policy" (23 December 2026)
- **Area:** site
- **Size:** S

## Means

The care guides' four newer points go into the published Aftercare Policy, so a client reads the same advice in the policy, the guides and the printed card.

## Now

- The policy is version 1.01 (`site/src/content/site/aftercare.ts`). The printed care card is made from it (`scripts/build/care-card-words.ts`), and the page's date follows it (`site/src/lib/page-dates.ts`).

## Change

- Keep dry for 48 hours, where it says 24 to 48.
- In the first week, shampoo twice at most.
- A service visit about once a month, or every two weeks if the scalp is oily.
- For redness, burning, swelling or a rash: message us, and see a doctor too.
- The version becomes 1.02, dated the day it is written, there and wherever the version is named. Every other sentence stays as it is.

## Not in scope

- The terms, and the guides' and the card's own words.

## Done when

- The policy, the guides and the card agree on the four points, held by a test that fails where one of them says something else.
- The page is right at 390 and 1440 px, with its new version and date.

## Questions asked

1. The guides say four things the published policy does not: which stands? **Answer:** "keep the new aftercare policy and update the published policy"

## Open

- Nothing. The version is named in the policy and in what makes the card (`scripts/build/care-card-words.ts`), and nowhere under `src/`, so nothing a client agreed to keeps it.
