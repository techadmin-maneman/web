# 0386. The site's header, menu and footer

- Status: accepted, on the owner's approval of 8 December 2026, from drawings of each beside the ones it replaces
- Date: 2026-12-08
- Topic: The site
- Amends [0263](0263-the-home-pages-order-and-bands.md), point 6: the header and the footer
- Amends [0326](0326-one-page-per-city.md), point 3: the footer's columns
- Amends [0344](0344-call-beside-whatsapp-and-careers.md), points 1 and 4: where the footer gives the number and Careers
- Amends [0373](0373-the-hair-system-pages.md): the header's and the footer's links to the range
- Amends [0382](0382-every-icon-lucides.md), point 2: LinkedIn's and Instagram's marks

## Context

The header led to three places and to none of the four hair systems. On a phone it led nowhere but home, Sign in and the
booking: the rest of the site was reached from the foot of a page. The footer gave the number twice, named no hair
system, and left out the company's number and registered office, which the Companies (Incorporation) Rules, 2014 (rule 26)
have a company put on its home page.

The owner asked for both to be world class and to show the site's map. The drawings followed what leading consumer brands
do: a panel of product photographs under the first link, a full-screen menu on a phone, and a footer of a few short groups
that a phone folds.

## Decision

1. **A laptop's header** (1024 px and wider): Hair systems, What it is, Try-on, Questions, Sign in and the free
   consultation. Hair systems opens a panel under the bar: the four, each its photograph and name, and the way to see
   them side by side. The page a visitor is on is underlined.
2. **Below that, a menu.** The bar keeps the lockup, Book and the menu's button. The menu fills the screen: the same four
   places, then Guides, Areas we cover and Careers smaller, then Sign in, WhatsApp and Call at its foot.
3. **Both are the browser's own `details`**, so they open before any script runs and without one. A script shuts them: on
   Escape, with the focus back on the button; on a link; on a press outside; and once the header no longer draws them, as
   when the screen crosses 1024 px or the try-on leaves its first step. While the menu is open nothing behind it can be
   reached.
4. **A flow keeps its own bar** (ADR 0265), with neither; the try-on's first step keeps the site's header whole (ADR 0371).
5. **The footer** has four groups: Hair systems (the four), Explore (What it is, Try-on, Guides, Questions), Areas (each
   city served, then all of them) and Company (Careers, LinkedIn, Instagram). A phone folds each under its name. Under the
   tagline WhatsApp has a line and Call another, each with the number (the owner, 9 December 2026), and Notices joins the
   legal links. The guides are not listed one by one: `/guides` lists them.
6. **The footer's last line names the company**: its name, its corporate identity number, its registered office, and
   whom to write to with a grievance. The words are locked in the console's editor, as a legal page's are.
7. **Gone:** "Delhi NCR · home service only", the Reach us and Learn columns, and LinkedIn's and Instagram's marks, which
   are words under Company.

## Consequences

- Sign in is in the menu on a phone, one tap further than it was.
- The four hair systems' links are on every page with the header, so search engines reach each from anywhere.
- A change of registered office or Grievance Officer changes the footer, the terms and the privacy policy together:
  `test/node/site/site-content.test.ts` holds them to each other.
- Tests: `e2e/header.e2e.ts`, `e2e/footer.e2e.ts`, `e2e/home.e2e.ts`.
