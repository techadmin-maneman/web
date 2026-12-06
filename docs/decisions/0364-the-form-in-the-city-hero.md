# 0364. The booking form in a city page's hero

- Status: accepted, on the owner's approval of 6 December 2026
- Date: 2026-12-06
- Topic: The site
- Amends [0326](0326-one-page-per-city.md): a city's hero holds /book's first step where the home page has its two
  buttons
- Amends [0363](0363-the-number-proved-and-the-area-first.md): the first step also runs in a city's hero, agreed to
  under one line, and hands /book what it kept
- Amends [0219](0219-one-line-consents.md): the hero's line links the Terms and the Privacy Policy, not a section of
  /notices

## Context

Gurgaon's paid ads land on `/areas/gurgaon` (ADR 0326). Its hero had the home page's two buttons, and booking started
on /book, which asks for the name, the number and two ticked agreements. The owner wanted the ad's first screen to
book, with no boxes to tick: one line the visitor agrees under, and no other change to the hero. The boards were
approved on 6 December 2026: `design/site-redesign/boards/PhoneCity.dc.html` and `LaptopCity.dc.html`.

## Decision

1. **Where.** Every city page's hero (`Hero.astro` with `form`), in the place of its two buttons. The footage, the
   area line, the turning line, the heading and the words above it are unchanged. The home page keeps its buttons.
2. **One field at a time, its button beside it.** Name, then Mobile, then the WhatsApp code, then "Do we come to
   you?". Then the answer: for a pincode we serve, its banner and "Book your free consultation →"; for one we do not,
   its banner and "Join the list". On a phone the step buttons hold the arrow alone, named with their words.
3. **/book's first step, run as it is.** `useFirstStep` and `usePincode` (`site/src/islands/home/HeroForm.tsx`): Continue
   at the number keeps the lead and sends the code (ADR 0363, point 2); the code's button confirms it; the pincode is
   /book's check. The parts and words are /book's. Only colours change for the navy: gold buttons, white labels, the
   quieter white for the line, errors in the ink's error colour; the fields stay white boxes, their placeholders
   /book's. Where the board drew /book's board, sizes follow the site's own: lines of what went wrong at 14 px
   (`site/src/styles/global.css`), and on a laptop the step buttons' words as far from their edges as /book's Check,
   the answer's buttons as its Book. The areas a typed name suggests drop below the hero, over the page, as /book's
   do.
4. **One line is the agreement.** Under the first two steps: "By booking, you agree to our Terms and Privacy Policy,
   and to WhatsApp updates." Its version, `landing-line-v1` (`src/config/notices.ts`), goes as `notice` with
   `POST /api/lead` and with the booking (`POST /api/consultations`), and the consent is recorded under it rather than
   under the boxes' `site-consultation-v2`. The API takes no other value there. The owner approved the line, with the
   boards, on 6 December 2026. No ad-measurement line shows, and the lead carries no `ad_notice`: the Privacy Policy
   says it, which the owner settled that day as enough, not a question for counsel.
5. **Book is the Lead, as on /book.** `POST /api/lead/served`; when it counts, `generate_lead` goes with `page: "city"`
   and `form_location: "hero"`, and the Pixel's `Lead` with its event ID, as on /book, both sent before the page leaves
   for /book.
6. **/book goes on from there.** The hero keeps the person (`mm_book_person`) and the answer (`mm_book_handed`) in the
   tab and opens /book. /book takes the answer once, as its first step's, and opens at step 2: the visit, or the list.
   Back shows its first step with the number proved and the pincode answered, its boxes ticked under the hero's line.
   A name or number changed there makes a new lead: the terms' box clears for the visitor to tick themselves, and the
   lead and its booking are agreed under /book's boxes.
7. **Nothing moves.** The hero's words sit at its foot, so the page's first frame waits until the form is in
   (`<link rel="expect" blocking="render">`; a browser without it draws as before); drawn before it, they stood 230 px
   lower and jumped up as it came in (Lighthouse's phone, 0.145 of shift). The form holds its tallest state's height
   (`--hero-form-min-h`), so no step and no error moves the field or the words above it: 206 px on a phone, where the number asked again after a code ran out and no new
   one could be sent takes three lines; 175 px on a laptop, where Book refused for want of a connection takes two.
   What went wrong wraps within its row, so a long line never widens a step and moves what is beside it, and beneath
   the code's boxes one line shows at a time: a new code refused takes the place of the note that one was sent. A
   wrong field that is on screen gets the focus without a scroll (`site/src/islands/useInvalidFocus.ts`). While a
   step's button sends, /book's sending mark takes its word's place, as in a phone's square, so the button keeps its
   width. Cloudflare's box, which holds its token from the first focus, takes room only while its widget shows, a
   challenge or its answer: Turnstile then marks it `data-challenge` (`packages/web-kit/turnstile.ts`). It sits
   beneath whichever step shows. The room it takes, at its tallest and with the gap above it, is kept from the first
   time it shows, and the hero grows by it as the form does, so the words keep their place when a challenge appears,
   and at every step after, should Cloudflare hide it again or not.
8. **The cookie bar waits for the hero.** On a phone it covered the form's line and its errors. On a page whose hero
   books, the bar asks once the hero has scrolled away, as the foot bar shows (owner, 6 December 2026). Tracking starts
   as it does on every page, and Cookie choices in the footer still brings the bar back at once.
9. **The form wakes once the page is idle.** Woken at once, its scripts queued ahead of the hero's poster, the largest
   paint, and held it past the site's 2.5 s on Lighthouse's phone (2.58 s, against 1.97 s without them). As on /r/, a
   name typed before then is kept, and a Next tapped then is drawn sending at once, as the form draws it, reloads
   nothing, and is answered as the form wakes, leaving the page where the visitor has since scrolled it.

## Consequences

- An ad's visitor books from the first screen; /book is unchanged for anyone who opens it, but for one thing: a wrong
  field already in sight, its top clear of the header and its foot of any bar, is focused where it is, not scrolled
  to the screen's middle.
- `landing-line-v1` is one of the site's notices (`site/src/content/site/notices.ts`), approved by the owner, so
  production's build takes it (`docs/site.md`, "Approving a notice"). A production release builds the site only after
  it has migrated the database and moved the API (`.github/workflows/deploy-production.yml`), so a notice is approved
  before it merges, or every release after it would stop there and roll back.
- The consent row says which line was agreed to.
- The server's copy of the Lead for Meta names /book as its page (`src/routes/public/lead.ts`), while the browser's
  names the city page. Meta pairs them by event ID; sending the page the press came from is a follow-up.
- The WhatsApp code's box sizes (`--flow-code-box-h`, `--flow-code-max`) are the site's, no longer only the booking
  pages'.
- The e2e tests' Turnstile draws the real widget's hidden token, so its box is never empty, as in production.
- Tests: `test/worker/site/public-lead.test.ts`, `test/worker/site/consultations.test.ts`, `e2e/gurgaon.e2e.ts`.
