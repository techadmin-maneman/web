# 0459. Every shared part stands on one page, and its picture is compared

- Status: accepted
- Date: 2026-12-25
- Topic: Platform
- Amends [0239](0239-technician-light-look.md), point 6: one page, `/_kit`, on every surface

## Context

The console and the technician app each had a page of shared parts, with samples of their own. The client app and the site
had none, and neither page showed every part. Their pictures were taken each night and compared with nothing, so a part
could change its look on four surfaces and nobody would be told.

## Decision

1. **One page, `/_kit`, on the site, both apps and the console,** in local builds alone. Its samples live beside the parts,
   in `packages/ui/shown/`, in eleven groups. A part exported without a sample fails a test. The page is a build of its own
   beside the surface's, whose own build refuses it: so no screen, on a local build or any other, loads a byte for it.
2. **Each surface draws the page in its own look,** so a change to a colour or a corner shows wherever it lands.
3. **Its pictures are kept in `docs/fidelity/kit/` and compared on every pull request,** in the image CI's browser tests
   run in, with the clock, the fonts and the motion fixed. One that differs, or is missing, fails.
4. **A pull request that writes a picture again waits for the `reviewed` label.** The pictures are how a person sees what
   a change to a part does.

## Consequences

- A change to a part that shows costs a run of `npm run kit:pictures` and a look at each picture that changed.
- A picture that moves on its own is mended in its sample, with a fixed value: the tolerance is not widened.
- The repository carries the pictures, and each change to one adds to its history.
