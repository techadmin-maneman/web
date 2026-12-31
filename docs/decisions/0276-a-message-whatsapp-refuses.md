# 0276. A message WhatsApp refuses

- Status: accepted, on the owner's rulings of 18 November 2026; point 8 added on the owner's ruling of 2 December 2026,
  point 7 rewritten on the owner's of 30 December 2026
- Date: 2026-11-18
- Topic: Messages and the CRM
- Amends [0197](0197-one-inbound-port.md), [0104](0104-the-try-ons-look-on-whatsapp-only.md)

## Context

The QA run's render check of 18 November sent 44 templates to the owner's phone from the business number, 30 seconds
apart. Meta delivered 22 and refused 22 with 131049, "not delivered to maintain healthy ecosystem engagement": its cap
on the marketing messages one person receives. Meta had filed those 22 as marketing whatever we submitted them as, and
among them were the cancel's confirmation, the refund's, a paid booking that did not go through, the no-show rulings,
the aftercare guide and the credits running out. A real try-on that morning was sent, and the look never arrived.

MSG91 told us each time: its webhook reports `failed`, with WhatsApp's code at the head of `reason`
("131049: This message was not delivered…"). The hook kept only delivered and read reports, so every refused
message stayed `sent`: no alert, no task, nothing on the client's record. The technician's job card and the no-show
evidence read a refused reminder as sent, so ops could rule a no-show charge against a client whose reminder never
arrived.

## Decision

1. **A refusal is recorded.** MSG91's `failed` report for a message we sent marks it `failed`, with `refused` and
   WhatsApp's code in `last_error` (`refused 131049`). Only a message still `sent` and not delivered is marked, so a
   repeated report, or one after a receipt, changes nothing (`src/domain/messages/inbound.ts`,
   `src/policy/message-refusals.ts`).
2. **Care tell the client another way.** A refused message about the client's visit, money or look is a task on the
   Tasks board, "Message not delivered", for Customer Care within the day, with the message's kind and WhatsApp's
   code; Care close it with how the client was told (`message_undelivered`, `src/domain/care/undelivered-messages.ts`,
   migration 0221's partial index). Not chased:
   - what offers rather than informs, which stays marketing: the referral thanks, the launch, the next visit's
     reminder, the waitlist's word; and the answer to a STOP;
   - a move's word, `visit_moved` and `move_proposed`, which Operations already chase as a move the client has not
     heard of, or not answered, so one refusal is one task in one team;
   - a word for the moment, the technician arriving or on the way, which is no use by the time Care could act.
3. **What reads a receipt says so.** The no-show evidence reads a refused reminder as "Not delivered · WhatsApp
   refused it", never as sent; the technician's job card reads it as sent and not delivered, which it is; the client's
   Care thread lists it, marked "not delivered".
4. **Care's words outlive the two-year sweep only as long as the client.** A message a closed task names is kept past
   the two years sent messages are, as a no-show's and a move's are, so erasing the client still finds the task and
   blanks why Care closed it.
5. **The service texts Meta filed as marketing are rewritten as utility** under new names, without the line that read
   as a sales prompt ("Book a new time…", "welcome to Mane Man", "today", which a message sent a day late gets
   wrong). The owner ruled so; referral, waitlist, launch and next-visit texts stay marketing.
6. **A look WhatsApp refuses is shown once in the client app after sign-in**, as the owner ruled. Home names it
   (`look_to_show`) while it is held and not yet shown; the app then opens Photos, where a client's try-on is shown
   behind their sign-in (ADR 0082), and says so (`POST /api/photos/try-on/{id}/shown`, `tryon_jobs.look_shown_at`),
   so it happens once. The look's alert, "Your try-on is ready", stays in the inbox as for every look.
7. **Four more go as versions WhatsApp files as utility**, their promotion taken out, since a template's category cannot
   be changed once it is approved. WhatsApp files by what a text says, whatever it is submitted as.
   - The look (`tryon_result_v3`) says it is ready and that it is an illustration, under the picture: no invitation, no
     link to book and no button. The flow a try-on starts sends the look and ends; one that asks for the booking later,
     as marketing, is ops' to make, and none is seeded. In an open chat the look goes as an ordinary message with its
     buttons, which WhatsApp does not file.
   - The demo's confirmation (`consultation_booked_v3`) no longer says "free".
   - The care of their own hair patch (`own_patch_care_v2`) no longer thanks them, nor says "today", so it goes the next
     day too.
   - An address we do not come to (`address_not_served_v4`) says the booking wasn't made, and not "yet".

   Each goes in place of the one before it once WhatsApp has approved it as utility; until then the one before goes. To
   whoever chose Hindi it goes in its own Hindi, else its English, never in an older version's Hindi. What composes the
   look still gives the link to book, for an earlier version's button and for words ops gave it; the send leaves out
   what the template does not take, as WhatsApp refuses a value more than it has
   (`test/worker/messages/utility-messages.test.ts`).

8. **A Care reply's receipts and refusal are kept as an automatic message's are.** MSG91's reports for a reply from
   the Care inbox, or the after-hours answer, fill in its `delivered_at` and `read_at` (migration 0248), or mark it
   `failed` with `refused` and WhatsApp's code; the thread shows "delivered" and "read" under it, or "Not delivered ·
   WhatsApp refused it (131047)", where a reply that never went says "Not sent". A reply that failed, at the send or
   after it, never counts as answering the chat: a refused one puts a chat Care left waiting on the client, or closed,
   back to waiting on us, unless Care have written since, so it is in the inbox and on the Tasks board again. A
   client's data export carries a reply's receipts. The after-hours answer of 2 December, sent from the wrong number
   and refused, showed as sent.

## Consequences

- A refused message is known as soon as MSG91 reports it, and a person acts on it.
- The rate of refusals per kind is not yet watched; one task per message is the alert. A rate alert belongs with the
  alerts' pacing (the QA plan's batch F3).
- A template rewritten under a new name loses any words the Words page set for its old name, for ops to set again.
- WhatsApp may file a template as marketing after it approved it as utility. Nothing of ours reads that; its refusals
  come as point 1's do, and a refused look is shown in the app as point 6 says.
