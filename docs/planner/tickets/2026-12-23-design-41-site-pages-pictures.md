# Website: pages, buttons and pictures

- **Asked:** "I want to set world class design rules across all surfaces and fix all inconsistencies" (22 December 2026)
- **Plan row:** 41
- **Area:** site
- **Size:** L
- **Needs first:** 19 Pictures, charts and visits
- **May change what a person sees:** Looks and behaviour only. No layout change. No word changes. Pictures and buttons
  get soft corners.

## Means

Every page of the site keeps its sections, order, pictures and words. Its buttons, links, folds and tables are the
shared library's, with one look each when hovered, pressed and focused. Pictures have the house's soft corners, and
every before-and-after is moved with the same handle.

## Now

Paths are under `site/src/`. Line numbers are today's.

- **60 raw elements borrow a look** instead of using a part: `buttonLook` 22, `textLinkLook` 24, `iconButtonLook` 5,
  `skipLinkLook` 1, `tableLook` 2, `panelDisclosureLook` 2, the ruled fold 4. Most are in `components/Header.astro`
  (15), `Footer.astro` (9), `home/Hero.astro`, `StickyBar.astro`, `ConsentBar.astro`, `PayLinkPage.astro`,
  `hair-systems/` and `pages/guides/[slug].astro`.
- **Sizes set by the page:** `Header.astro:211-219`, `:367-372`, `:386-390`, `home/Hero.astro:392`,
  `StickyBar.astro:124`.
- **Square pictures:** results, the try-on teaser, the Norwood tiles, range cards, how it works, guides, films and the
  try-on's pair.
- **Three before-and-afters:** `islands/BeforeAfter.tsx`, `islands/ResultsGallery.tsx`, `islands/tryon/Picture.tsx`,
  with the handle's own values at `styles/tokens-site.css:203`.
- **Facts drawn by hand:** `hair-systems/Details.astro:26-66`, `CompareToggle.module.css:82-102`,
  `pages/notices.astro:32`, `components/LegalPage.astro:92`.
- **Steps drawn by hand:** `home/HowItWorks.astro:51`, `:86` ("01") and `islands/invite/Invite.module.css:126-147`
  ("1").
- **Tokens:** 17 names in `styles/tokens-site.css` are read by nothing: `--column-min-narrow`, `--fs-body`, `--fs-h1`,
  `--fs-h2`, `--fs-h3`, `--fs-lead`, `--measure-closing`, `--split-min`, `--split-min-mid` and the eight `--space-2xs`
  to `--space-3xl`.

All 62 places: `places/41.md`. None is fixed yet.

**Drawings**

- **Main, A-SitePhone:** the header, the first screen's pair, the results, the range, the close. Take corners, buttons
  and tags.
- **W-patches, W-patch, W-patch-phone:** cards, facts, comparison. **W-try:** the pair of pictures.
- **W-area, W-guide, W-aftercare, W-pay:** buttons, folds, facts and text styles.
- The drawings win on look. The page wins on what it holds and in what order.

**Start from**

1. `site/src/components/Compare.astro`, `site/src/islands/refs-as-props.ts`, `docs/site.md`
2. `site/src/components/Header.astro`, `Footer.astro`, `StickyBar.astro`, `ConsentBar.astro`
3. `site/src/components/home/`, `site/src/components/hair-systems/`, `site/src/layouts/TextPage.astro`,
   `site/src/pages/guides/[slug].astro`
4. `site/src/islands/BeforeAfter.tsx`, `ResultsGallery.tsx`, `tryon/Picture.tsx`
5. `site/src/styles/global.css`, `tokens-site.css`
6. `test/node/architecture/shared-controls.test.ts`, `scripts/ci/lighthouse.ts`

## Change

Build it in three groups of commits, each leaving the site whole: **a** steps 1 to 4, **b** steps 5 and 6, **c** steps 7 to 9.

**a: buttons, links, header and footer**

1. **How a page uses a part.** An Astro page imports the `packages/ui` component and draws it with no `client:` word.
   Astro renders it to plain HTML at build, and the page ships no script for it. `components/Compare.astro:27` already
   does this with `CompareToggle`. An element that a page's own small script opens (the menu, the consent bar) keeps the
   attributes that script reads.
2. **Replace the 60.** File by file:
   - `buttonLook` becomes `Button` or `ButtonLink`; `iconButtonLook` becomes `IconButton`
   - `textLinkLook` becomes `TextLink` where it goes to a page. Where it does something, it becomes a boxed `Button` in
     the same place
   - `skipLinkLook` becomes `SkipLink`; `tableLook` becomes `Table`
   - `panelDisclosureLook` and the ruled fold become `Disclosure` with `look="site"` (row 16), which keeps today's look
     and place

   Keep each link's address, its tracking attributes, its accessible name and its place. When nothing calls a look
   helper, delete the helper from `packages/ui`.

3. **Sizes.** The library's heights: 52 px for the main button, 48 px for any other, 44 px in the laptop's header and 40
   px in the phone's header. The first screen's pair stays 56 px. Corners are 10 px. One weight, 600. Each button keeps
   today's width: full width where it is full width now. Delete the per-page sizes listed above. Every tap area on a
   phone is at least 48 px, with the header's shorter button padded out to it.
4. **WhatsApp and call.** Two looks: WhatsApp the filled or outlined button of its place, call the plain one, both with
   the shared icon. Order and words stay. Every control has a hover, a pressed and a focused look, all from the library.

**b: pictures**

5. **Corners and labels.** Pictures use the shared `Photo`: 14 px corners, today's shape, crop and sizes. The films and
   the try-on's pair too. The first screen's film stays square and full width. The "ours" column of the comparison has
   14 px corners at its top and foot. Tags over a picture use `PhotoLabel`, 12 px from the edges, padding 6 10, 8 px
   corners. `PhotoLabel` draws "Illustration" on the two places that show it today (`home/Norwood.astro:94`,
   `islands/home/NorwoodPicker.tsx:116`) and nowhere new.

6. **One before-and-after.** All three use the shared `Compare`. White line 2 px; handle 44 px, round, white, with the
   small shadow; Before in the top left corner and After in the top right. It starts at 46% as today, moves with a drag,
   a tap and the arrow keys, and can be read by a screen reader. Each picture keeps its own shape and its own centre.
   The first paint shows both halves with no script. Results that swap cross-fade in 300 ms, and swap at once under
   reduced motion. Delete the site's own handle styles and `--compare-knob-radius`.

**c: headings, facts, steps, tokens**

7. **Headings.** The three page-title sizes stay and get names in the shared type styles. Section headings, sub-headings and labels take named styles at today's sizes. Where two differ today at a phone's or a laptop's width, each keeps its own: none are joined. `layouts/TextPage.astro` and `components/LegalPage.astro` use
   them.

8. **Facts and steps.** The four fact lists use `DescriptionList`, the legal version table with its 180 px first column.
   The two sets of steps use `NumberedSteps`, each with the numerals it shows today. Folds keep how they open: one at a
   time where it is one at a time now.

9. **Tokens.** Row 7 deletes the 17 unread names and adds the test for them. Check both are in; add what is missing.
   Give `--site-fs-closing` and `--flow-title`, and `--site-fs-hero-title` and `--fs-h5`, one name each: each pair is
   the same size at 390 and at 1440 px. In `test/node/architecture/shared-controls.test.ts` take out the `SHARED_LOOK`
   allowance, so a raw control on a page fails. Update `packages/ui/README.md:194` and `docs/site.md` to say pages use
   the parts.

**What the weight and Lighthouse checks hold**

- `npm run lighthouse` runs home, `/areas`, `/areas/gurgaon`, `/hair-patches`, `/hair-patches/natural`, `/try`, `/book`,
  `/r/PREVIEW1`, one guide, `/privacy` and the 404 on its phone profile, median of three: performance 0.90 at least;
  accessibility, best practices and SEO 0.95 at least (no SEO figure for the 404); largest paint 2,500 ms at most; shift
  0.1 at most; blocking time 200 ms at most.
- A page with no moving part ships no more script than today. A new test (step 1) counts the script files of each built
  page and fails if a still page gains one.
- Script and CSS per page, gzipped, are written in the pull request, before and after. No page's CSS grows by more than
  5 KB.
- Pictures keep their files, widths and loading order, so their weight does not move. The film rules stay.
- The security policy stays: no style attributes, no `data:` pictures.

## Not in scope

- Every word on the site, picture tags included. They wait with row 2, on hold. A new "Illustration" tag waits with
  them.
- Sections, columns, picture sizes and the order of links. Moving any would need the owner's yes.
- Privacy, terms and notice text. Only the parts around it change.
- The booking, try-on and stop forms: row 40.

## Done when

- At 390 and 1440 px, beside today's page, only the parts, corners and buttons differ. Before and after pictures cover
  every page Lighthouse runs, `/aftercare`, a closed payment link and the 404.
- The text of every built page is the same before and after, word for word and in the same order.
- Every picture keeps its place and shape within 1 px.
- The menu, consent bar and folds work with script off as far as they do today.

**Checks by name**

- Run and update: `e2e/home.e2e.ts` (:539 holds the first paint of the handle), `header.e2e.ts`, `footer.e2e.ts`,
  `hair-systems.e2e.ts`, `guides.e2e.ts`, `gurgaon.e2e.ts`, `legal-links.e2e.ts`, `launch.e2e.ts`, `call.e2e.ts`,
  `try.e2e.ts`, `analytics.e2e.ts`, `usage.e2e.ts`.
- Run: `e2e/accessibility.e2e.ts`, `keyboard-and-layout.e2e.ts`, `site-look.e2e.ts`, `site-sizes.e2e.ts`.
- Run: `test/node/site/site-content.test.ts`, `site-tokens.test.ts`, `site-assets.test.ts`, `site-hair-systems.test.ts`,
  `site-guides.test.ts`, `site-hero-film.test.ts`, `site-headers.test.ts`, `test/node/packages/brand-package.test.ts`,
  `test/node/front-ends/ui-package.test.ts`.
- `test/node/site/site-tokens.test.ts` fails on a site token that nothing reads (added by row 7).
- New, `site-scripts.test.ts` in `test/node/site/` (new): a page with no island has the same script files as before.
- New, `e2e/home.e2e.ts`: the handle moves with the arrow keys, and results swap at once under reduced motion.
- `shared-controls.test.ts`: the allowed look helpers on pages fall from 60 to 0.
- The count of look declarations in `site/src` falls, and is nought after this ticket and row 40. No class is
  passed to a shared part from `site/src`; a plain wrapper places it.

## Questions asked

1. Does the site take the new look? **Answer:** "Go with A, but don't change the website layout"
2. May the layout change? **Answer:** "Ensure that the layout changes only in these spots"

## Open

- A page where a boxed button in place of a link moves its line or the section below it: set `Status: question` with today's
  and the new pictures side by side, and stop.
- Anything a person would notice that no approved change covers: do not build it. Set `Status: question` with today's and the new pictures side by side, and stop.
