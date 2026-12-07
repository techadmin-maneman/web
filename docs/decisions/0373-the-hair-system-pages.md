# 0373. The hair systems' own pages

- Status: accepted, on the owner's approval of 7 December 2026
- Date: 2026-12-07
- Topic: The site
- Amends [0215](0215-the-range-as-a-table.md): each hair system's page gives its life in months too, from the range's
  table, and the materials guide no longer names Indian remy hair
- Amends [0263](0263-the-home-pages-order-and-bands.md): the header's and the footer's "The range" open `/hair-systems`

## Context

A search for "French lace hair system", and an ad for one, had nowhere to land: the range was one table on the home
page. The owner wanted a page for each of the four, in the site's own design, with the suppliers' catalogue photographs,
and enough detail (the knots, the rim, the hair) to stand apart from poorly made imports. They approved the mockup on
7 December 2026, with three rulings: no mention of Remy hair; "100% human hair" stays; Celebrity's hairline is bleached.

## Decision

1. **Five pages.** `/hair-systems` is the range; `/hair-systems/essential`, `/active`, `/natural` and `/celebrity` are one
   each. Their words are `site/src/content/hair-systems.ts`, which the Words page lists.
2. **The site's own sections.** Each page is built from what the home page already draws: the try-on teaser's layout for
   the hero, How it works' for "How it's made", the comparison's table and toggles, the questions' two columns, and the
   teaser, the guarantee, the questions and the closing band themselves. White, cool and navy take turns, and a phone has
   the sticky bar.
3. **What gives a hair system away.** A table sets a poor hair system against ours, point by point. It names no maker
   and no country.
4. **The range's table stays the one source.** A page reads its base, its life and its visits from it
   (`site/src/lib/hair-systems.ts`), Celebrity's base excepted, which gives its thickness. A few questions and reasons say
   the life or the visits again in words, so whoever changes the table changes those by hand. The rest is the product
   guide's of 6 October 2026, the materials guide's, and the suppliers' figures for weight and length.
5. **No Remy hair anywhere on the site.** The materials guide's line on it is gone. Every hair system says 100% real
   human hair, and a lace front with bleached knots.
6. **No price, supplier or model** is named. Search engines are told each is a Product with no offer or rating, its
   questions, and the way back.
7. **Every row has a line above and beneath it,** a list of links under a table included (`LinkRows`' `ruled`). One has
   none above, as on the home page: the first beneath a phone's toggles, whose own edge stands over it.
8. **The cookie bar waits for the hero,** as on a city's page (ADR 0364, point 8): on a phone under about 740 px tall it
   covered Book, and on `/hair-systems` two of the four hair systems.
9. **The home page keeps its table,** with a link beside its intro. The header, the footer and every guide link in too.

## Consequences

- Most catalogue photographs are 216 to 600 px wide, so they look soft on a laptop. Originals replace them under the same
  names in `site/src/assets`.
- A shared link shows the site's own card. A card each waits for those originals.
- Google lists a Product with no price, review or rating as incomplete in Search Console. The site gives no price
  before the consultation (ADR 0361), so that stays.
- Sharing the home page's sections split its styles across twelve files, and its largest paint passed the budget. The
  build now joins each page's into one, and a phone's toggles wake after the first paint (`docs/site.md`).
- Tests: `test/node/site/site-hair-systems.test.ts`, `e2e/hair-systems.e2e.ts`.
