# 0380. The range's cards on the home page, and links to it

- Status: accepted, on the owner's rulings of 6 and 8 December 2026
- Date: 2026-12-08
- Topic: The site
- Amends [0215](0215-the-range-as-a-table.md): the range's table is on `/hair-systems` alone
- Amends [0263](0263-the-home-pages-order-and-bands.md): the home page's range is four cards, with no toggle on a phone
- Amends [0373](0373-the-hair-system-pages.md), point 9: the home page no longer keeps its table
- Amends [0351](0351-a-campaign-links-landing.md), point 1: a campaign link can open the range or one of the four

## Context

Each hair system has a page of its own (0373), yet the home page still gave the whole comparison, and nothing on it
opened one of the four. The owner asked whether the table still made sense there, and approved photograph cards in its
place. A campaign link could not open a hair system's page, so an ad for one could not land on it.

## Decision

1. **Four cards.** The home page's range is `/hair-systems`' own cards (`site/src/components/hair-systems/Cards.astro`):
   a photograph, the name and what it is made for, each opening that hair system's page. Two across on a phone, four on
   a laptop. The photographs load as they near the screen, each inside a hairline, as most have the cool ground's own
   colour behind them.
2. **The table on `/hair-systems`,** which the line above the cards opens: "See them side by side".
3. **Lands on gains five pages:** The range, and Mane Man Essential, Active, Natural and Celebrity. A link made before
   keeps its page. A society's pincode still goes to /book alone.

## Consequences

- The Words page no longer lists the range's four short and full names under Home: each card takes its hair system's.
- Tests: `e2e/home.e2e.ts`, `e2e/hair-systems.e2e.ts`, `test/worker/attribution/link-landings.test.ts`,
  `test/node/site/site-hair-systems.test.ts`.
