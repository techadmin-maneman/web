## What changes, and why

<!-- One or two sentences a reviewer reads first. Name the finding, issue or ADR it answers. -->

## How it was tested

<!-- The tests added or run, and anything checked by hand. -->

## What a person will see change

<!-- One of: "No layout change", or the approved change numbers, a line each: what moved, and where. -->

<!-- New words on screen, a line each, and the approved list each is in. "No new words" if none. -->

<!-- Before and after pictures of every screen touched, side by side, invented people only: 390 px, and 1440 px where there is a laptop page. "Nothing on screen" if none is. -->

## Before marking it ready

- [ ] The title is `<area>: <what changes>`, 72 characters or fewer (CONTRIBUTING.md)
- [ ] Layout changes only as the approved change numbers above say. Every other screen keeps its blocks, order, tabs and columns
- [ ] Words change only as an approved list says, and each new word is on one
- [ ] Nothing else a person would notice changed: nothing moved, added or removed, and no other price, rule or message. Anything more was asked about before it was built, and the owner's yes is quoted above, with today beside the new
- [ ] Every part comes from `packages/ui`, and follows the [design standard](https://github.com/techadmin-maneman/web/blob/main/docs/design-standard.md)
- [ ] Every comment beside the code I changed is still true
- [ ] `npm run gen` run, if a route's schema, a migration, a binding, an ADR's status, the copy or a setting changed
- [ ] Under 800 changed lines in files people wrote, or the description says why it cannot be split
- [ ] `hold-for-review` added, if it should wait for a person whatever it touches
