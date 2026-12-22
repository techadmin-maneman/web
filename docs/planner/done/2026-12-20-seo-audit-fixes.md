# SEO fixes from the 15 December audit

- **Asked:** "SEO fixes from the Dec 15 audit" (the heading of ask 13 in the owner's tech plan for the week of 21
  December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** site
- **Size:** L

## Means

The site fixes what the 15 December SEO audit found: sitemap dates, three guides rewritten to competitor length, the
Gurgaon area page, two new pages, the Google Business Profile link, llms.txt and unused JavaScript. All new copy goes
to the owner for review before it goes live. The Google review request stays as it is.

## Now

- The audit found stale sitemap dates (the sitemap is written by `sitemapFile`, `site/src/lib/static-files.ts`, from
  `site/astro.config.ts`).
- Guides of about 150 words against competitors' 1,200 (`site/src/content/guides.ts`: `what-a-hair-patch-costs`,
  `what-is-a-hair-patch`, `hair-patch-or-transplant` among them).
- A weak Gurgaon area page (`site/src/pages/areas/[city].astro`).
- No page for "hair patch for men" or wig versus patch.
- No link from the site's business details to the Google Business Profile (the LocalBusiness details in
  `site/src/lib/structured-data.ts`).
- No llms.txt, and 163 KiB of unused JavaScript.
- The Google review request is already sent 7 days after a first fit (`review_request_v1`,
  `src/domain/visits/nudges.ts`),
  only to clients who agreed to marketing messages.

## Change

- Correct sitemap last-modified dates.
- Rewrite the cost, what-is and patch versus transplant guides to competitor length, with photos and an FAQ, and no
  prices.
- New heading and copy on the Gurgaon area page.
- New pages for "hair patch for men" and wig versus patch.
- Link the LocalBusiness details to the Google Business Profile, without a price range, and check the 301 redirects.
- Add llms.txt and trim the unused JavaScript.
- All new copy comes to the owner for review before it goes live.

## Not in scope

- Prices, directory listings, press, Google Business Profile edits and indexing requests.
- The Google review request: no change.
- The other guides and area pages.

## Done when

- The sitemap's last-modified dates are correct in the built site (and on staging once merged).
- The cost, what-is and patch versus transplant guides are at competitor length, with photos and an FAQ, and no prices.
- The Gurgaon area page has its new heading and copy.
- The "hair patch for men" and wig versus patch pages are in the built site (and on staging once merged).
- The LocalBusiness details link to the Google Business Profile with no price range, and the 301 redirects are checked.
- llms.txt is served and the unused JavaScript is trimmed.
- Each audit item above is fixed in the built site (and on staging once merged), and the copy is the version the owner
  approved.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 13 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "SEO fixes from the Dec 15 audit"
2. Said back: the site fixes each item the 15 December audit found, from sitemap dates to unused JavaScript, with new
   guides and pages whose copy the owner approves first; prices, listings, press, profile edits, indexing and the
   review request stay out. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan",
   then "Yes, two at a time" (20 December 2026)

## Open

- All new copy goes to the owner for review before it goes live.
- Built in PR 19 with asks 3 and 4; needs PR 4 merged first (the demo and hair patch words on the site) and the owner's
  photo and copy review.
