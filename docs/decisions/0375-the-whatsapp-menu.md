# 0375. The WhatsApp menu

- Status: accepted, on the owner's approval of 7 December 2026
- Date: 2026-12-07
- Topic: Messages and the CRM
- Amends [0133](0133-the-after-hours-reply.md): someone new who chose Hindi gets the after-hours answer in Hindi, and the
  menu's own messages never count as it
- Amends [0144](0144-care-numbers.md): a chat of the menu's buttons alone, which nobody wrote in, is in none of Care's
  figures
- Amends [0005](0005-environment-isolation-in-wrangler-config.md): production's Worker, and no other, may call staging's
- Amends [0200](0200-staging-tenants-of-its-own.md), item 4: staging has no number of its own, and tests on production's

## Context

Someone new who wrote to our WhatsApp number, from an ad or the site, waited for Care to write back, in English. The owner
wanted them answered at once, in English or Hindi, with a way to book, to see their new look and to reach a person.

## Decision

1. **Who.** A number that is nobody's with a visit or a payment (`people.client_since`), and no working technician's.
   Everyone else's messages go to Care as they did.
2. **What.** Their first message gets two language buttons. The language pressed gets the menu, a before and after with
   three buttons: Book consultation and See your new look open the site's pages, until each has a form inside WhatsApp;
   Talk to us says when Care answer. Any later message gets the menu again, and "Language" or "भाषा" the language
   buttons. Several messages within 20 seconds get one answer, and a chat at most 30 a day, so another company's robot
   that answers ours stops.
3. **Care have the last word.** Everything said is in the Care inbox as before, with each menu message and each press as
   a small line. Once they press Talk to us, or Care write back, the menu leaves their words to Care until Care close the
   chat. A button still answers, as its own label promises; its words, typed, go to Care, whom they may be answering.
4. **What waits on Care.** Words, and Talk to us, open the chat, so Care's reply clock and the lead alert run until Care
   reply ([0323](0323-the-unanswered-lead-alert.md)), though the menu answered: it cannot tell a question from a hello.
   Any other button leaves the chat as it stood, a closed one closed. One begun with a button is closed until they write.
5. **Our own code, not MSG91's bot builder,** which cannot see our clients or our slots and cannot be tested. What was
   sent and pressed is `chat_messages.menu`; the language and when they asked for a person are on `conversations`, since a
   number has one chat. The words are `src/config/whatsapp-menu.ts`.
6. **A switch.** Settings · Care · WhatsApp menu, off until ops turn it on.
7. **Staging tests on the one number.** There is no second number, so production hands the messages of the phones in
   `WHATSAPP_STAGING_NUMBERS` to staging's hook, over a binding to staging's Worker, and does nothing else with them. A
   report on a message sent to one goes to both, without the message's words.

## Consequences

- A menu message goes as a free chat message inside WhatsApp's 24 hours, never as a paid template.
- WhatsApp fetches the menu's picture from a public address; staging's site is not public, so staging gives the
  repository's copy of it.
- How MSG91 reports a press is not documented, so a press is read from every place it may be, its words among them.
