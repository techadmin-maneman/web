# 0367. Messaging a cohort

- Status: accepted, on the owner's rulings of 6 December 2026
- Date: 2026-12-07
- Topic: Platform

## Context

Growth sees PostHog's cohorts in the console ([ADR 0366](0366-posthog-cohorts-in-the-console.md)) and wants to act on
one: a WhatsApp message to the members who agreed to hear from us, and a list of the rest to call. The design is
`docs/posthog/DESIGN.md` (5.8), its plan `docs/posthog/PLAN.md` ("PR 3 outline").

## Decision

1. **Growth picks one of the cohort templates** (`COHORT_TEMPLATES`, `src/config/message-templates.ts`): to book a free
   consultation, or back to the app. Each is a marketing template sent under the launch alert's consent
   (`whatsapp_launches`) and ends with its stop button, which withdraws that consent alone. Their words are the
   builder's until the owner's yes (open point 193); they stay in `AWAITING_APPROVAL` until WhatsApp approves them, so
   until then their messages are skipped wherever MSG91 would send them.
2. **A send writes a row in `cohort_sends`** (migration 0260) for each member it queues a message for, and the message
   (`cohort_message`) has that row as its subject. Its words are composed when its turn comes, the consent read again
   then: one withdrawn meanwhile stops it, and an erased client's row is gone. A cohort's message is WhatsApp's alone,
   as the nudges are: no alert is written beside it in the app.
3. **A client's cohort messages are theirs.** The data export gives them as "Our messages to the groups you were in",
   by group and message, with when it was written and, once it left, when it was sent; erasure deletes them, the
   messages keeping their kind and date. They outlive turning measurement off, which deletes the client's groups: the
   gap is counted from them.
4. **A STOP reply is a no.** A STOP withdraws what the client gave and records their no to each WhatsApp purpose they
   had said nothing on (`stopByReply`, `src/domain/messages/stop-messages.ts`), so a client who replied STOP is never
   on a call list, whatever they had agreed to; it is answered only where it withdrew a yes. The withdrawals and the
   noes go in one batch. A STOP received before this change is found in the client's Care thread and recorded the same
   way, dated when they sent the first (migration 0262). Threads archived after a quiet year are not read: none is a year
   old.
5. **Who a send reaches is the members page's reach** (`REACH`, `src/domain/analytics/usage-console.ts`; ADR 0366,
   5), of an open cohort's members in the sender's own places, as they stand when it is asked (`cohortSendPlan`):
   WhatsApp where their latest word on news of launches is yes and they have not had that template within the gap;
   the call list where they let us contact them and never turned our WhatsApp off; no one else. The check before a
   send says how many it reaches, how many had it already and how many are left to call.
6. **The gap is one setting**, Settings › Growth › Cohorts, "Same cohort message again after"
   (`cohort_message_days`, 30 days, 1 to 365): a client has the same template once in it, whichever cohort it went to.
   It is read again as the send's batch writes, so a send confirmed twice at once goes to each member once.
7. **Two console routes**, each in `ROUTE_NEEDS`. `POST /api/cohorts/{id}/sends`, for Growth managing, in their own
   places: without `confirm` it answers who the template would reach and writes nothing; with it, it writes each
   member's row and message in one batch, with a `cohort.send` audit entry (the template, the sends written, counted
   from the rows the batch wrote, and the number to call), then queues the messages in the paced line. A confirm with no
   one left to send to, or that wrote no one because another was confirmed at once, is refused (`nobody_to_send`), with
   no `cohort.send` entry. Where MSG91 sends, a template still in `AWAITING_APPROVAL` is refused (`template_awaiting`):
   MSG91 would skip every message while the rows held their members back for the gap.
   `GET /api/cohorts/{id}/calls`, for Growth and Customer Care, lists those to call, in their own places: each one's
   name, city and number.
8. **PostHog is told of a message as it leaves**, by the queue that sends it (`src/queues/messaging.ts`), as "Cohort
   message sent" (`cohort_message_sent`) with its template: one stopped on its way, its consent withdrawn or its client
   erased, was never had. The privacy policy's list of what PostHog is told says so.
9. **A call is about the client's own business.** The call list opens with "Call only about their own visit, quote or
   problem. Never a sales pitch.": its members did not agree to news on WhatsApp, and India's telemarketing rules allow
   them a call about their own service, never a sale.
10. **`usage_events` is made again to take the new event** (migration 0261, a contract step by `docs/migrations.md`
    since it drops a table): the table is copied with the wider `CHECK`, the old one dropped, the copy renamed and its
    two indexes made again. Nothing points at it and its columns are unchanged, so the Worker already deployed writes it
    as before, and it lands in the same release as the Worker that writes the new event.

## Consequences

- Nothing reaches a client before the owner words the templates and WhatsApp approves them. Staging sends through
  MSG91 as production does, so the flow is tried end to end locally, where the stub sends them.
- A cohort's message is one more marketing message under the launch alert's consent, beside the nudges: stopping one
  stops them all, and no visit's message.
- Growth sees who a cohort's message would reach before it goes. Activity shows who messaged a cohort and when, and the
  audit entry keeps the template and how many it went to. PostHog counts each message against the client, by template,
  so a cohort can be built of those who had one and still did not book.
- The console's names and words for each template are the template's own, read from
  `src/config/message-templates.ts`. Where WhatsApp's approved form draws a link as a button
  (`src/config/approved-templates.ts`), the preview still writes it out, as the launch panel's does.
