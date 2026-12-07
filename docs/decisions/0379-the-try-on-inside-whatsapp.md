# 0379. The try-on inside WhatsApp

- Status: accepted, on the owner's approval of 7 December 2026
- Date: 2026-12-07
- Topic: The try-on
- Amends [0104](0104-the-try-ons-look-on-whatsapp-only.md): a photograph may be sent in WhatsApp, which proves the number
  itself, and its look comes back in the same chat
- Amends [0375](0375-the-whatsapp-menu.md): See your new look opens a form inside WhatsApp
- Amends [0376](0376-booking-inside-whatsapp.md): a form's token says which form it is, and the endpoint answers two
- Amends [0094](0094-where-a-consent-was-given.md): a consent given in the form is `whatsapp_try_on`

## Context

The menu's See your new look opened `/try`, which asked for the number WhatsApp had already proved and for a code sent back
to the same chat. The owner approved the try-on without leaving WhatsApp, in English or Hindi.

## Decision

1. **The form.** A photograph, taken or chosen; one of the six looks, with their pictures; then that it is on its way. It
   asks for a name only where WhatsApp has none. `scripts/lib/look-form.ts` draws it and `src/config/look-form.ts` has its
   words, which in English are `/try`'s.
2. **The photograph goes with Send my look,** and not before. WhatsApp holds it locked and gives us where it is and what opens it.
   We fetch it from WhatsApp's servers alone, open it, and have Cloudflare Images make it the size the try-on takes and
   a small copy, as the browser does on the site. One we cannot use leaves nothing behind.
3. **It is the site's try-on from there:** the same job, lead, limits and 14 days, and one look per number in the days ops
   set. There is no visitor and no address to count, so the number is: ten photographs a day, and of those we can use, the
   tries the site gives it. A number out of them is told so when it asks for the form, at its photograph, and where its
   last look fails, with Book and Talk to us.
4. **What it agrees to.** The photo's line is the form's only one, so it is the agreement to the look being sent as well, under
   notices of its own: `whatsapp-look-v1`, and the two lines' Hindi. They link to the section `gate-v8` does, so a
   look sent here is shared with Meta as one from the site is ([0362](0362-tryon-look-shared.md)). Google is told of none,
   since there is no visitor of the site's to tell it of.
5. **The look comes back in the chat,** its picture with Book consultation and Talk to us beneath it. Where they last wrote
   more than a day ago, or MSG91 refuses that as it is sent, the approved template goes in its place. Where MSG91 does not
   answer in time, nothing does, as the look may have gone.
6. **A look that fails is told in the chat:** what was wrong and Try another photo, or that it was our fault, with the way to
   try again or book. From the site the page says it, as before.
7. **A second look.** Someone who has had theirs, or whose look is being made, is told so, with Book and Talk to us, in
   place of the form.
8. **Without it, the link.** Where an environment has no form or no secrets, the try-on is stopped, or MSG91 refuses the form as it is
   sent, See your new look sends the site's link, as before.

## Consequences

- Each photograph takes two of the month's Cloudflare Images transformations; past them, the form says to try again
  and an alert tells us.
- WhatsApp keeps its locked copy of the photograph for up to 20 days, which we cannot shorten (`docs/open-points.md`,
  item 194).
- A press whose answer is lost may be pressed again: one look is made, unless it has failed since.
- A picture sent in the chat itself is not read, as before: the form is where the try-on's notice is agreed to. Its words
  say to take or choose a photo, and its button opens the form.
- The form is drawn by WhatsApp, in its own type and colours, so it is not our design system's.
