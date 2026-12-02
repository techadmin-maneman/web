# 0353. The Gurgaon hero's wide cut, and "See your new look"

- Status: accepted, on the owner's feedback of 2 December 2026
- Amends [0321](0321-the-gurgaon-page.md) on the hero's wide cut, and [0264](0264-the-hero-restyled.md) on the try-on's
  button
- Date: 2026-12-02
- Topic: The site

## Context

The owner, on Gurgaon's page at a laptop's width: "Rishabh's hairline is not visible and the video is focused
completely on his face." The wide cut set the upright film across the hero's full height, in the middle, behind the
headline and under the scrim that darkens the top, and a short laptop's hero, wider than 16:9, cropped its top; a
selfie filled it with a face. The owner also asked that "Try a new look" read "See your new look" throughout, the try-on
page's title with it.

## Decision

1. **The wide cut sets the upright film beside the words**, as a panel in the right third of the frame,
   three quarters of the frame high, top and bottom inside the band no laptop's crop of the 16:9 film reaches, edges
   feathered, on a soft wash of its own colours in place of a blurred close-up. Each subject shows head, hairline and
   shoulders, clear of the headline. The phone's cut is as it was. The recipe is beside the footage
   (`site/src/content/site/media.ts`).
2. **The try-on's button reads "See your new look"**: the hero's, the guides', the waitlist's, and the try-on page's
   title.

## Consequences

- The wide film is cut from the phone's, 406 x 720, as before; its panel is smaller than the old full-height cut, so
  nothing is upscaled further.
- The design boards keep "Try a new look"; the site's words are the owner's.
