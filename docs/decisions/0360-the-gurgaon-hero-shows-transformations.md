# 0360. The Gurgaon hero shows transformations

- Status: accepted, on the owner's approval of 3 December 2026
- Amends [0353](0353-the-gurgaon-heros-wide-cut.md) on the hero's footage and how each shot is framed
- Date: 2026-12-03
- Topic: The site

## Context

The owner, on the hero 0353 made: it was "too zoomed in on Rishabh's face in desktop so much that his hairline was not
visible", with "a lot of white space above people's head on desktop". They asked to go back to the launch films' hero
loop: "The hero loops for city pages need to show actual transformations." On phones, Nitin's head sat lower than the
others' and everyone stood left of centre. A window narrowed to a phone's width and widened again kept the phone's film,
drawn across the desktop hero.

## Decision

1. **The film is the launch loop's transformations**: Nitin standing, Nitin seated, then Rishabh standing, each before
   to after. Rishabh's selfie in the salon is dropped. There are no Before or After labels. Phones play the same edit.
2. **Each shot is framed on its own**, so every head starts at the same height and is about the same size: the top of
   the head at 14% of the wide film's height and 10% of the phone's. On the phone each face is centred, and the frame
   follows Nitin's face as he turns his head. Behind each shot is a blur of the wall above the head.
3. **The wide film is about 2.3:1**, the panel at the right on screen (the film is drawn mirrored), and is held at its
   top, so a short laptop window crops only its foot. The phone's film is upright and centred.
4. **A screen that crosses a phone's width swaps to the other film**, as when a window is resized or a tablet turned,
   so the wide hero never draws the phone's film.

The recipe is beside the footage (`site/src/content/site/media.ts`).

## Consequences

- The wide film is 1920 x 840 and under 900 KB; the phone's is 406 x 720 and under 350 KB.
- Only Gurgaon's page has its own hero, as only Gurgaon is served.
- The swap is in the shared hero, so every page's hero swaps its film when a screen crosses a phone's width: a phone
  turned on its side loads the wide film, as a wider screen would.
