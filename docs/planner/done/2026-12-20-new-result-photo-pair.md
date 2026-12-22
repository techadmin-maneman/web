# A new before-and-after pair in the third result slot

- **Asked:** "New before and after photo" (the heading of ask 3 in the owner's tech plan for the week of 21 December
  2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** site
- **Size:** S

## Means

The owner's new front before-and-after pair, with both faces blurred, replaces the third result pair on the site, and
only that one. Its caption stays unless the owner gives a new one. Nothing else on the site changes.

## Now

- The site's results show before-and-after pairs from `site/src/content/site/media.ts` (`resultPairs`, from line 131),
  drawn by `site/src/components/home/Results.astro`.
- The third pair, the back of the head before and after the fit, captioned "Head held high again.", is at lines 150 to
  152 of `site/src/content/site/media.ts`.

## Change

- The owner's new front before-and-after pair, with both faces blurred, replaces the third pair only.
- Its caption stays unless the owner gives a new one.

## Not in scope

- Every other pair, photo, film and image on the site: nothing else on the site changes.
- Blurring photos anywhere else, or in the console.

## Done when

- The third slot shows the new pair, with both faces blurred.
- The other pairs are untouched, and the third pair's caption is unchanged unless the owner gave a new one.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 3 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "New before and after photo"
2. Said back: the owner's new front before-and-after pair, both faces blurred, takes the third result slot and keeps
   its caption unless a new one is given; nothing else on the site changes. Is that right? **Answer:** the owner
   approved the whole plan: "Implement this tech plan", then "Yes, two at a time" (20 December 2026)

## Open

- Waits for the owner's new photo pair, and a new caption if they want one.
- The plan says the site shows three pairs; `resultPairs` on `origin/main` holds four, all shown. The third, at lines
  150 to 152, is the one replaced; the fourth stays.
- Built in PR 19 with asks 4 and 13; needs PR 4 merged first (the demo and hair patch words on the site) and the owner's
  photo and copy review.
