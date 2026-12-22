# 0435. WhatsApp's templates are rows, with the code's texts as the way back

- Status: accepted
- Date: 2026-12-22
- Topic: Messages and the CRM
- Amends [0114](0114-whatsapp-business-platform-through-msg91.md): a send reads its template from the database, not from
  `src/config/approved-templates.ts`
- Amends [0128](0128-messages-with-the-words-set.md): what MSG91 sends is its template's row, and the words set on the
  Words page still never reach it

## Context

Each WhatsApp template's text, buttons, category and approval were in code, so changing one, or marking it approved,
took a release. Ops are to edit the messages themselves, in flows on the console. For that a message's words have to be
data, and a sent message has to say which version of them it went in.

## Decision

1. **A row for each version, and one for each version's text in a language.** `message_template_versions` holds a
   version's name at WhatsApp, the message it is a version of, its number, its category and whether a picture goes above
   it; `message_template_texts` its text, the param each variable takes, its buttons and its status, in English and in
   Hindi. The migration fills both from the code's texts, and sends the same messages, in the same words, as before it.
2. **A send reads the rows** (`templateToSend`, `src/domain/messages/template-rows.ts`): the newest version whose English
   WhatsApp has approved, and its Hindi where that is approved too. So does everything that asks whether a template is
   approved before a message is written: the nudges, the questions before a visit, the reminder and a cohort's send.
3. **A sent message keeps the version it went as,** in `outbound_messages.template_version`: none for one that went as a
   message with buttons in the chat, and none for those sent before.
4. **The code's texts are the way back.** Where a message's rows are missing, broken, ask for what the message does not
   have, have lost the button that stops messages, or cannot be read, it goes in the code's text and ops are told once
   (`template_rows`), once for them all where no template has a row or none can be read. What asks whether a template is approved asks the code's lists then, so a message whose words or
   whose writing turns on it goes too. The rows are read before the message is claimed, so a fault in them sends
   nothing twice.
5. **The login code stays in code.** It has no row and its send reads none, so a fault in the database's templates stops
   no sign-in.
6. **The words set on the Words page still go through the bridge alone.** They are in `word_versions`, which MSG91's
   sends ignore as before, and no row is made from them.
7. **A new template, or one WhatsApp approves, changes in both places,** in one pull request: the code's texts and lists,
   and a migration for the rows. A test holds every row to the code's text of it, and every request to MSG91 made from
   the rows to the one made from the code, to the byte.

## Consequences

- One more read of the database for each message sent.
- The console's preview of a cohort's message is still the code's text, the same words while the two are held together.
- The migration goes before the Workers in a deploy, and the release before it neither reads the tables nor minds the new
  column, so a deploy leaves no message unsent, and neither does going back a release.
- Tests: `test/worker/messages/template-rows.test.ts`.
