# 0388. Every message in the chat, and an alert for each that waits

- Status: accepted, on the owner's approval of 13 December 2026
- Date: 2026-12-13
- Topic: Messages and the CRM
- Supersedes [0323](0323-the-unanswered-lead-alert.md): every message that waits on us rings, not a new lead's alone
- Amends [0129](0129-the-care-inbox.md): a client we have written to has a chat before they write, and our automatic
  messages show their words
- Amends [0375](0375-the-whatsapp-menu.md): Talk to us makes a chat a priority, and the menu's messages and presses show
  in full

## Context

Care saw each automatic message as a line naming it, and no chat at all for a client who had never written. The alert for
a new lead (0323) had never rung in production: no phone was turned on, it reached only whoever was on shift, and it left
out every client already fitted. The owner asked for every message in the chat, and for alerts that ring.

## Decision

1. **Every message in full.** An automatic message keeps its words and its buttons as it went (`outbound_messages.text`,
   `buttons`), and a menu message its buttons (`chat_messages.buttons`). The address a button opens is never kept, since
   some sign a client in. A login code shows as "Login code sent", never the code. Messages sent before this show by name.
2. **A chat for every client written to.** Our first message to a client opens a closed chat on their number, and 0271
   opened one for each client already written to. Care can search it and read it; with nothing from the client, WhatsApp
   lets no reply through, so it offers the phone call instead.
3. **Priority** is a chat waiting on us whose client asked for a person, reported a problem in the app, or has a live visit
   today or tomorrow. A technician's chat never is: Operations answer it.
4. **Every message rings once, at once; a priority one again** every few minutes until we reply or close the chat, and for
   24 hours at most, when WhatsApp stops letting a reply through. The minutes are `care_times.lead_alert`, five by default.
   Outside Care's hours only a priority rings, and a visit counts there only if it did when they wrote, so midnight makes
   no phone ring.
5. **Who.** Those on Care shift first. With no phone of theirs to ring, or no reply in 15 minutes, all of Care and the
   admins. The banner on every console page names the priority chats to the same people, by the same rule. The 15 minutes
   run from what the client first wrote, not from a menu button pressed before it.
6. **A push says why a chat waits and for how long, never whose it is.** Its words are sealed for the one phone
   (RFC 8291), so the push service cannot read them, and it opens the chat. A phone turned on before this has given no
   keys, and gets "New message" alone until its console is opened again.
7. **The console says when nothing would ring.** A Care person or an admin on a device that takes no alerts is told on
   every page, and the Care team page counts each person's devices.
8. **The inbox** lists every chat waiting on us first, the priority ones above the rest, the longest waiting at the top.
   The count beside Messages is the chats waiting on us.

## Consequences

- `lead_alert_pushes` is no longer written, read or swept; a later release drops it ([migrations](../migrations.md)).
  What a chat rang for is on `conversations`.
- `GET /api/message-alerts` and `POST /api/message-alerts/phone` replace `GET /api/leads/waiting` and
  `POST /api/leads/alerts-phone`. A console page open since the release before keeps its last banner until it is loaded
  again.
- An erasure blanks an automatic message's words and buttons with the rest, and those of a message that names the client
  to whoever invited them, and closes their chats. A client's export carries the words.
- A client who moves to a number takes the chat there where nobody wrote in it, where it was never linked to a record, or
  where a record that gave the number up wrote all of it in the last 90 days: a number rests that long before anyone new
  has it, so the words are theirs. Any other is closed, keeps its words under whoever wrote them, and lets the number go.
- The rings take half of a cron run's outside calls at most, so the jobs after them keep theirs, and each
  person's newest phone rings before anyone's second. A chat left over rings the next minute, those that have never rung
  first.
- The Funnel's first reply (ADR 0324) is as it was.
- Tests: `test/node/policy/message-alerts.test.ts`, `test/worker/care/message-alerts.test.ts`,
  `test/worker/care/automatic-messages.test.ts`, `test/worker/care/inbox.test.ts`, `test/node/api/push-payload.test.ts`,
  `test/node/database/migration-0271.test.ts`, `test/worker/messages/message-words.test.ts`.
