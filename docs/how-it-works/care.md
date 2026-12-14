# Customer Care, as it works now

How a client's word reaches us and is answered. One central Care team answers every chat; what needs a city goes to that city.

## The inbox

Every number that writes to our WhatsApp number, and every client we have written to, has one thread, matched to its client where we know the number (`src/domain/care/inbox.ts`). It holds every message in full, the automatic ones too, a login code only as having gone (`src/domain/care/chat-thread.ts`). A client who writes again reopens their thread. A photo, a voice note or another file they send shows as a line saying it came, with its caption, and not the file itself (ADR 0381). Someone new is a lead from their first message, under the name WhatsApp gives, or their number where it gives none (`src/domain/care/leads-from-chats.ts`); Care press Not a client for a supplier or a wrong number, which takes them off the leads and closes the chat, until it is pressed again or they do more than write (`src/domain/care/mark-not-a-client.ts`). A client's word from the app that something is wrong with their hair system or a visit lands in the same thread (`src/domain/care/app-reports.ts`).

Care answer in their own words, from our number, and every reply is kept in the thread whether it went or not; a note only staff see; a thread closed when it is done (`src/domain/care/replies.ts`). Saved answers fill in the client's name and next visit (`src/domain/care/quick-replies.ts`). A Care reply goes to whoever wrote; only one to a test record off the allowlist is kept unsent. The after-hours answer, being automatic, goes only where every automatic message may (`src/policy/staging-test-records.ts`).

## Who answers, and by when

Each client has a named Care person, given at their first chat to the one with the fewest (`src/domain/care/care-people.ts`). Each member goes on and off shift, and a Customer Care manager sets days off and leave and moves every client of one member to another, on Care team beside Messages, also in Settings · Care; who covers whom follows from them, worked out as it is read (`src/domain/care/cover.ts`).

The reply clock counts in Care's hours, set in Settings · Rules (`care_times`): a chat past its reply-by time becomes a task on the Tasks board (`src/domain/care/chat-tasks.ts`). Every message that waits on us rings Care's phones once, and a priority one (they asked for a person, reported a problem, or have a visit today or tomorrow) every few minutes until it is answered, with a banner on every console page: those on shift first, then all of Care and the admins (`src/policy/message-alerts.ts`, `src/domain/care/message-alerts.ts`). A message outside Care's hours gets, once a night, a word on when Care are back (`src/domain/care/after-hours.ts`), unless the menu answers it. The Care numbers say whether the same-day promise held over a period (`src/domain/care/care-numbers.ts`).

## The WhatsApp menu

Someone new who writes, with no visit or payment yet, is answered at once where Settings · Care · WhatsApp menu is on (`src/domain/whatsapp/menu.ts`): two language buttons, then a menu in English or Hindi to book, see their new look or talk to us. Care's thread shows each of those messages and each button pressed. Book and See your new look each open a form inside WhatsApp once it is set up (`src/domain/whatsapp/booking-form.ts`, ADR 0376; `src/domain/whatsapp/look-form.ts`, ADR 0379), and the site's page until then. A look asked for there comes back in the chat, or why it could not be made does. The menu leaves the chat to Care once the person presses Talk to us, or Care write back, until Care close it; a closed chat that Care write in is theirs too. Words and Talk to us wait on Care; the other buttons leave the chat as it stood. What we send someone who chose Hindi goes in Hindi up to the end of their consultation, once WhatsApp has approved it (`src/domain/messages/message-language.ts`, ADR 0377).

## What Care can do

- **Send a matter to a city**, when it needs a technician's visit or a word with the city team: a City matter on that city's board, closed with what was done (`src/domain/care/city-matters.ts`).
- **Give a remedy**: free service visits with why, granted at once within the limit ops set (`remedy_limit`). Above it, a remedy waits on a Customer Care manager, who decides it from its task's drawer; one given by a manager or an admin is granted at once, and Activity says it went past the limit (`src/domain/care/remedies.ts`, ADR 0315).
- **Take a grievance**, answered within the 30 days the app promises (`src/domain/ops/grievances.ts`).

## The Tasks board

What ops still have to do is read from the queues themselves, never kept as a table (`src/domain/ops/tasks.ts`, `src/domain/ops/task-queues.ts`). Each statement keeps to the caller's cities, so one city's queues never crowd out another's, and every count is the whole queue (`src/domain/ops/task-reach.ts`). Each group's allowance is in Settings · Rules (`task_sla_hours`). A task leaves when its thing is done; a visit left partly done, an at-risk client and a City matter may be closed with why (`src/policy/tasks.ts`). An at-risk client leaves by itself once they count as lost (`lost_after_days`).

Someone who wears a patch we did not supply is called before it ends: its type and the month it was fitted are recorded on their page or by a technician (`src/domain/clients/current-patch.ts`), and "Patch ending soon" comes up the days before its month that ops set (`patch_wear`, Settings · Reminders). It stops for anyone who asks, and once we have fitted them.

## Decisions still worth reading

- [0129, the Care inbox](../decisions/0129-the-care-inbox.md) and [0130, replies](../decisions/0130-replies-from-the-care-inbox.md).
- [0396, whoever writes is a lead](../decisions/0396-whoever-writes-is-a-lead.md).
- [0132, the reply clock](../decisions/0132-the-reply-clock.md) and [0135, city matters](../decisions/0135-city-matters.md).
- [0143, remedies](../decisions/0143-remedies.md).
- [0375, the WhatsApp menu](../decisions/0375-the-whatsapp-menu.md).
- [0388, every message in the chat, and its alert](../decisions/0388-every-message-in-the-chat.md).
- [0407, the patch they wear](../decisions/0407-the-patch-they-wear.md).
- [0092, task owners](../decisions/0092-task-owners.md), for whose each task is and which close.
