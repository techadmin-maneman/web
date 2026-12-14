# 0409. The new logo

- Status: accepted, on the owner's ruling of 14 December 2026
- Date: 2026-12-14
- Topic: Platform
- Amends [0312](0312-the-consoles-favicon-everywhere.md): a tab's icon stands on a ground of its own, light or dark
- Amends [0022](0022-site-departures-from-v2.md): the wordmark has one cut, whatever its width
- Amends [0286](0286-the-icons-are-the-mark.md): the mark is 0.62 of a home-screen icon's width, as the new kit has it

## Context

The owner gave a new logo on 14 December, to be used everywhere but in the ads: a crown over a wave of hair, the name in
new letters, the two together, and icons gilt on navy and navy on white.

## Decision

1. **The kit is kept as given** (`design/brand/kit`), and one script makes from it every drawing the code uses
   (`scripts/build/make-brand.ts`): the SVGs in `design/brand` and the path data in `packages/brand/marks.ts`. No shape
   is changed, and a kit drawn another way is refused rather than drawn in part.
2. **A header has the mark beside the name.** The kit sets the name below the mark, too tall for a header, so we set the
   two side by side from the kit's own parts: the name 0.36 of the mark's height, about a third of the mark's width away
   (`LOCKUP`), on the site, at the client app's sign-in and in the console's menu, whose mark is 32 px tall for it. Where
   there is room, as on a shared link's card and the house referral card, the logo is the kit's own.
3. **One wordmark for every size.** The old kit had a second cut for small sizes; the new one has none.
4. **Icons go by what is behind them.** Gilt on navy on a home screen. Navy on white where the place is light: Razorpay's
   Checkout and search engines. A tab's icon follows the browser, navy on white in a light one and gilt on navy in a
   dark one, with gilt on navy for a browser that reads no SVG icon. The mark is larger in a tab's icon than in the
   kit's, 0.82 of the width, since at 16 px the kit's leaves it ten pixels.
5. **On the referral card** the new mark and name stand where the board drew the old: 40 px from the right, 34 from the
   foot, 18 apart. The app draws a client's own card, before it is made, by the same places.

## Consequences

- The new lockup is a quarter wider. The site's header shows the mark alone on a screen under 357 px, where it was 328.
- The house referral card is version 4 and a shared page's card version 2, so chats fetch them afresh.
- A referral card a client made before this keeps the old logo, which is part of its picture, until they make it again.
- Books' invoices, Razorpay's account, the WhatsApp and Google profiles and Instagram carry a logo of their own, set in
  each.
- Tests: `test/node/packages/brand-package.test.ts`, `test/node/apps/app/app-pwa.test.ts`,
  `test/node/front-ends/app-referral-card.test.ts`, `e2e/launch.e2e.ts`, `e2e/header.e2e.ts`.
