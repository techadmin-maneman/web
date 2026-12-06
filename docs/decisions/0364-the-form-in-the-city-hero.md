# 0364. The booking form in a city page's hero

- Status: accepted, on the owner's approval of 6 December 2026
- Date: 2026-12-06
- Topic: The site
- Amends [0326](0326-one-page-per-city.md): a city's hero holds /book's first step where the home page has its two
  buttons
- Amends [0363](0363-the-number-proved-and-the-area-first.md): the first step also runs in a city's hero, agreed to
  under one line, and hands /book what it kept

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
   quieter white for the line, errors in the ink's error colour. Where the board drew /book's board, sizes follow the
   site's own rules (`site/src/styles/global.css`): lines of what went wrong at 14 px, buttons' words 32 px from their
   edges.
4. **One line is the agreement.** Under the first two steps: "By booking, you agree to our Terms and Privacy Policy,
   and to WhatsApp updates." Its version, `landing-line-v1` (`src/config/notices.ts`), goes as `notice` with
   `POST /api/lead` and with the booking (`POST /api/consultations`), and the consent is recorded under it rather than
   under the boxes' `site-consultation-v2`. The API takes no other value there. No ad-measurement line shows, and the
   lead carries no `ad_notice`: the Privacy Policy says it.
5. **Book is the Lead, as on /book.** `POST /api/lead/served`; when it counts, `generate_lead` and the Pixel's `Lead` go
   with `page: "city"` and `form_location: "hero"`, sent before the page leaves for /book.
6. **/book goes on from there.** The hero keeps the person (`mm_book_person`) and the answer (`mm_book_handed`) in the
   tab and opens /book. /book takes the answer once, as its first step's, and opens at step 2: the visit, or the list.
   Back shows its first step with the number proved and the pincode answered. A lead kept from /book's own form after
   that, a number changed there, is agreed under /book's boxes, and so is its booking.
7. **Nothing moves.** The form holds its tallest step's height, a wrong code's (`--hero-form-min-h`), so no step and no
   error moves the field or the words above it. A wrong field that is on screen gets the focus without a scroll
   (`site/src/islands/useInvalidFocus.ts`).
8. **The cookie bar waits for the hero.** On a phone it covered the form's line and its errors. On a page whose hero
   books, the bar asks once the hero has scrolled away, as the foot bar shows (owner, 6 December 2026). Tracking starts
   as it does on every page, and Cookie choices in the footer still brings the bar back at once.

## Consequences

- An ad's visitor books from the first screen; /book is unchanged for anyone who opens it.
- The consent row says which line was agreed to.
- The server's copy of the Lead for Meta names /book as its page (`src/routes/public/lead.ts`), while the browser's
  names the city page. Meta pairs them by event ID; sending the page the press came from is a follow-up.
- The WhatsApp code's box sizes (`--flow-code-box-h`, `--flow-code-max`) are the site's, no longer only the booking
  pages'.
- Tests: `test/worker/site/public-lead.test.ts`, `test/worker/site/consultations.test.ts`, `e2e/gurgaon.e2e.ts`.
