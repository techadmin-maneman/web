# 0371. The try-on opens on one screen

- Status: accepted, on the owner's approval of 7 December 2026
- Date: 2026-12-07
- Topic: The site
- Amends [0265](0265-book-and-try-on-the-client-apps-look.md): the try-on's first step draws the site's header, with no
  top bar, step bar or "Step 1 of 3"
- Amends [0364](0364-the-form-in-the-city-hero.md), point 8: the cookie bar waits for the try-on's first step too

## Context

Ads are to land on `/try`. Its first step opened with three photo tips and a grey box, under a bar of its own, and the
cookie bar covered its buttons. The owner wanted one page with nothing to scroll, the home page's own before and after,
and no questions or founder's note. They approved the screen on 7 December 2026:
`design/site-redesign/boards/PhoneTry.dc.html` and `LaptopTry.dc.html`.

## Decision

1. **One screen.** Under the site's header: "Try-on", the title, the home teaser's line, the teaser's before and after,
   Take a photo, Choose a photo, "Free. Deleted after 14 days. Never used to train AI." and the Terms line. There is no
   footer.
2. **Nothing to scroll.** On a phone the before and after takes the height the rest leaves it, never under 120 px. On a
   screen 620 px tall or less, as in an app's own browser, the two buttons share a row. A laptop sets it beside the
   words, up to 600 px tall. Only a screen too short for all that, such as a phone on its side, scrolls.
3. **The tips go.** The camera still says when a photo is too dark.
4. **The site's header shows on this step alone.** The step carries `data-first-screen`, which `Header.astro` and
   `ConsentBar.astro` read with `:has()`. From the second step `/try` is ADR 0265's flow.
5. **The cookie bar asks from the second step.** On the first it would cover the buttons, so it isn't drawn there, on a
   visitor's way back too. Tracking starts as it does on every page.

## Consequences

- The first step's largest paint is now a photograph. The try-on wakes once both are drawn (`client:drawn`,
  `site/src/lib/client-drawn.ts`), so its scripts don't queue ahead of them. Woken at once, Lighthouse's phone read 2.7 to
  2.9 s against the site's 2.5 s; woken once idle, as a city page's form is (ADR 0364, point 9), 1.9 to 2.6 s, since the
  browser is idle before its first paint too; woken once drawn, 1.8 to 1.9 s.
- Before it wakes, the slider moves, and a photo button pressed is drawn busy and answered as it wakes. A browser that
  will not open the photo picker so long after the press (Chrome, 5 seconds) leaves the button for another.
- The island draws the photographs from their addresses (`site/src/lib/island-picture.ts`). Handed the page's own, it
  could not draw them again on the way back: Trusted Types (ADR 0206) refuses their HTML, and the try-on crashed.
- A browser without `:has()` (before Chrome 105, Safari 15.4 or Firefox 121) shows the first step with no header on a
  phone, the flow's bar on a laptop, and the cookie bar.
