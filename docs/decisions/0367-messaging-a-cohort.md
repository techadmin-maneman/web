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
   by group and message; erasure deletes them, the messages keeping their kind and date.
4. **A STOP reply is a no.** A STOP withdraws what the client gave and records their no to each WhatsApp purpose they
   had said nothing on (`stopByReply`, `src/domain/messages/stop-messages.ts`), so a client who replied STOP is never
   on a call list, whatever they had agreed to; it is answered only where it withdrew a yes. STOP replies received
   before this change from clients who had agreed to nothing recorded nothing, and are not written again.

## Consequences

- Nothing reaches a client before the owner words the templates and WhatsApp approves them. Staging sends through
  MSG91 as production does, so the flow is tried end to end locally, where the stub sends them.
- A cohort's message is one more marketing message under the launch alert's consent, beside the nudges: stopping one
  stops them all, and no visit's message.
