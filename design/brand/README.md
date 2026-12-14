# Mane Man — logo files

The logo of 14 December 2026: the crown over the wave of hair, and the name. `kit/` holds the owner's files as they were
given; every SVG beside this file is made from them by

    node scripts/build/make-brand.ts

which changes no shape. To change the logo, replace the files in `kit/` and run it, then
`node scripts/build/make-house-card.ts` for the referral card. Never edit an SVG here by hand.

Every file is a filled outline: no strokes, no live text, no fonts.

## The mark

    mark-navy.svg      #16233A   on white
    mark-gilt.svg      #C9A363   on navy
    mark-white.svg     #FDFDFB   on navy, in one colour
    mark-black.svg     #000000   single-colour print

1.2 times as wide as it is tall.

## The wordmark

    wordmark-navy.svg  wordmark-gilt.svg  wordmark-white.svg

One cut for every size. The letters are drawn, not set: never type the name in a typeface in its place.

## The logo, two ways

    logo-navy.svg    logo-gilt.svg    logo-white.svg     the mark above the name, as the kit has it
    lockup-navy.svg  lockup-gilt.svg  lockup-white.svg   the mark beside the name, for a header

`-gilt` is a gilt mark with a white name, for navy. The kit has no side-by-side version: ours puts the name at 0.36 of
the mark's height, a third of the mark's width away, each on the other's middle (`LOCKUP`,
`packages/brand/marks.ts`). Keep at least that gap clear on every side.

## Icons

| Where                                     | Drawn                                                          |
| ----------------------------------------- | -------------------------------------------------------------- |
| A phone's home screen                     | gilt on navy, the mark 0.62 of the width, as the kit's icons    |
| A browser's tab (`icon.svg`)              | navy on white in a light browser, gilt on navy in a dark one    |
| A tab where SVG icons are not read (PNGs) | gilt on navy                                                    |
| Razorpay's Checkout, search engines       | navy on white                                                   |

In a tab the mark is larger, 0.82 of the width, to read at 16 px. All are drawn at build time
(`packages/brand/images.ts`); the decision is `docs/decisions/0409-the-new-logo.md`.

## Never

Stretch, condense or rotate. Add a shadow, bevel, gradient or outline. Recolour outside the cuts above. Place the mark
on a gold field.

## Colour

    Ink navy      #16233A
    Gilt          #C9A363    on navy only
    White         #FDFDFB
