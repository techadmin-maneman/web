# 0381. A photo sent in the chat

- Status: accepted, on the owner's ruling of 8 December 2026
- Date: 2026-12-08
- Topic: Messages and the CRM
- Amends [0129](0129-the-care-inbox.md): a message with no words is in its thread too

## Context

A photo or a voice note sent to our WhatsApp number reached nobody: its thread took words alone, so a client who sent a
picture of a lifting hairline waited on a Care team that never knew. MSG91's webhook guide says it names the kind of
each message (`contentType`) and passes WhatsApp's own report on (`messages`), but shows no photo's.

## Decision

1. **Care read that it came.** A photo is "Sent a photo" in its thread, and a video, a voice note, a document, a location
   or a contact likewise, with its caption after it. It opens the thread and starts Care's reply clock, as words do, and
   someone new is answered with the menu.
2. **A caption of STOP stops our messages,** as the word alone does.
3. **A sticker or a reaction files nothing,** as before: neither asks for an answer.

## Consequences

- Care do not see the photo itself. That waits on MSG91 saying how it passes one on; its guide says a link to one works
  for 30 days.
- The try-on still reads no photo from the chat: its form is where its notice is agreed to
  ([0379](0379-the-try-on-inside-whatsapp.md)).
- Tests: `test/worker/messages/msg91-hook.test.ts`, `test/worker/whatsapp/menu.test.ts`.
