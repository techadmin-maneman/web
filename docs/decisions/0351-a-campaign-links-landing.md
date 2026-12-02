# 0351. A campaign link's landing

- Status: accepted, on the owner's ruling of 2 December 2026
- Amends [0288](0288-attribution-and-conversions.md) on where a campaign link sends its visitor
- Date: 2026-12-02
- Topic: Platform

## Context

Every campaign link sent its visitor to /book (0288, point 7), set in code. The owner asked why there was no landing
page to choose, and ruled: "implement it so that we have a per campaign landing page that is set when the campaign is
created". A link's code travels with the visitor's touch, which the site keeps and the booking reads (0288), so a
visitor who lands elsewhere and books later still has the link's discount and is counted to it.

## Decision

1. **A link sends its visitor to the page chosen as it is made**, Lands on in both New society activation and New offer
   link: Book a consultation (`/book`), the home page (`/`), the try-on (`/try`), or its city's Areas page
   (`/areas/<city>`). It is set once and shown on the link's record; every link made before keeps /book.
2. **The page carries the link's tags and code**; a society's pincode goes to /book alone, which fills it in.
3. **An Areas page only for a city the site shows**: a link with no city, or whose city serves no pincode, is refused
   it (`landing`), since the site has no such page; the console offers it only to a link with a city. Should the site
   stop showing the city later, the link sends its visitor to /book, with its tags and code, until it shows it again.
4. **A retired link sends its visitor to its page alone**, with no tags and no code, where it sent them to /book before.
5. **The site sends a visitor to our own pages only**: mm-api builds its answer to `LANDING_PAGE`
   (`src/policy/campaign-links.ts`), and the site's Worker holds it to the same rule, so no answer can send a visitor
   to another host; one that does not match is plain /book. The Areas pages' addresses come from one rule for the site and mm-api (`areasSlug`).

## Consequences

- A society link landing elsewhere asks the resident for their pincode on /book, as a visitor who came in any other way
  is asked.
- An Areas page exists for a city the site was built showing: a city first served after the site's last release has its
  page from the next.
