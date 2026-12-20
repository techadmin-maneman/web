# 0420. The demo, the hair patch's types, and a technician no message names

- Status: accepted, on the owner's yes of 20 December 2026
- Date: 2026-12-20
- Topic: The site
- Amends [0387](0387-hair-patch.md): the visit's words change as the product's did, and a bare "patch",
  "piece" or "system" naming the product is refused too
- Amends [0407](0407-the-patch-they-wear.md): the types read as our own range does, and Others is one of them
- Amends [0290](0290-allotted-the-evening-before.md): a WhatsApp message names no technician, fixed or draft

## Context

People read "consultation" for the free first visit, "patch" beside "hair patch" for the product, and types of hair
patch ("French lace", "Mono") that nothing else we show uses. Messages named the technician, who can change until the
visit.

## Decision

1. **The visit is a "demo"**, and "demo and fit" where the fit is in the same visit; "डेमो" and "डेमो और फ़िट" in Hindi.
   The client stage after it reads "Demo done". The code keeps `consultation`: the visit type, columns, API paths and
   file names. No address on the site held the word, so none moves.
2. **The product is always "hair patch"**, never "patch", "piece" or "system" alone, in any copy
   (`test/node/architecture/client-glossary.test.ts`). Stored keys such as `own_patch` stay. Stock words that cover a
   labelled tool as well say "item", and an amount keeps the unit an item is counted in ("2 pieces"). The line a client
   accepts before we service a hair patch we did not supply says so too, under a new wording date; nobody who accepted it
   is asked again.
3. **The types of hair patch someone wears that we did not supply** read None, Essential (`mono`), Active
   (`french_lace`), Natural (`silk`), Celebrity (`skin`), Others (`other`) and Not known. What is stored does not change,
   so a record reads by its new name. Others is worn six months until ops say otherwise, so its call comes up as the
   rest's do (migration 0288).
4. **Every WhatsApp message says "your technician"**, "आपके टेक्नीशियन" in Hindi, from the client's confirmation to a
   no-show's ruling. The app, the console and the technician app go on naming them.
5. **The changed WhatsApp texts are new templates**, held in `AWAITING_APPROVAL` until WhatsApp approves them. Until
   then the version before goes on being sent, so nobody misses a confirmation or a reminder; once a new one leaves the
   list it takes the old one's place (`inForce`, `src/config/template-versions.ts`), in Hindi too, so it leaves only when
   both languages are approved. The Words page lists the one being sent. Five more, about the service of someone's own
   hair patch, are written and wait in the same list; nothing sends them yet. WhatsApp approved all 22, the Hindi
   included, on 20 December 2026, and none is in the list since.
6. **The legal pages keep their words until their next version.** Nobody is asked to agree again for this alone.

## Consequences

- The glossary test lets the old words stand only in the legal pages, the notices already shown, the WhatsApp texts a
  next version takes over from, and the opening words of links already out.
- A service's name is data ops keep, and the app, the site's payment and the console draw it as it stands. Two say the
  old words: "Consultation", which migration 0050 named, and "Service, your own patch". Ops rename them "Demo" and
  "Service, your own hair patch" on the services page, which renames their items in Books, before this is released:
  until then a client choosing between a demo and a demo and fit reads "Consultation" on the first card, and either old
  word on the Review step.
- The reasons a fit was not done are data too, once ops have saved that list: "Piece damaged" and "Wrong piece" keep
  their Hindi until ops rename them in Settings.
- PostHog's actions are matched by name (`src/config/usage-actions.ts`): the four that said "consultation" are renamed in
  PostHog before `scripts/ops/usage-actions.ts` next runs with `--apply`, or it makes four more beside them.
- Tests: `test/worker/messages/technician-unnamed.test.ts`, `test/node/architecture/client-glossary.test.ts`,
  `test/node/policy/current-patch.test.ts`, `test/node/database/migration-0288.test.ts`.
