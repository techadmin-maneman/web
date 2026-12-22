# WhatsApp flows: eight pull requests, PRs 28 to 35

- **Asked:** "Do B. It needs to be fully customizable" (21 December 2026, of the flow builder), then "go ahead with the plan" (22 December 2026)
- **Area:** WhatsApp messages, console
- **Size:** XL, in eight

## Means

Every WhatsApp flow is data that ops see and change on one page: its waits, branches, words and messages. The page opens with every flow the code runs
today, editable. The switch is complete: one engine, no trial beside the old code.

## Now

- Texts, waits and triggers are in the code: `src/config/message-templates.ts`, `src/config/approved-templates.ts`, `src/config/hindi-templates.ts`,
  `src/domain/visits/nudges.ts`, `src/domain/visits/follow-ups.ts`, `src/domain/messages/visit-messages.ts`.
- `scripts/ops/whatsapp-templates.ts` submits templates to MSG91 and reads their status.

## Change

Each pull request is a section of the plan. The drawings are in `../web-pr-21/.handoff-logs/designs/round-2/`; the older ticket is
[whatsapp-flows-screen](2026-12-20-whatsapp-flows-screen.md).

### The owner's answers (22 December 2026 13:45)

"go ahead with the plan and your recommendations except for" 3, 8 and 9. They win over anything below and over the drawings' older answers.

1. Messages that go at once (booked, moved, cancelled, on the way): staff may reword them, switch them off and add steps after them, not delay or
   re-route them. The arrival message and any about money stay locked.
2. Counts start at the true number: people already mid-way are entered. This replaces "counts start at zero". **Changed 22 December, 23:22:** "ensure that
   only new customers enter the flow. The rest can be added to various stages of the flow later based on their status". Nobody is entered part-way.
3. **"this should not be in settings anymore. Instead it should be set up in the workflow."** Every wait lives in its flow's step and nowhere else: its
   Settings row goes when the step can be edited (PR 32), and any other code that read the setting reads the flow's published value. This replaces
   round 2's answer 1 (one value in two places). Whoever may publish a flow may change its waits. The 6 pm reminder hour, shared by many
   messages, is not a wait: it stays on Reminders, as answered on 21 December.
4. Message wording leaves the Words page for Flows (PR 33).
5. One promotional message a person a day, across all flows: a setting.
6. "Has the tag" is the campaign link a person came from; the stages are lead, consulted, fitted and active.
7. Growth's cohort messages, the STOP answer and the after-hours reply stay out.
8. **"yes. The messages should show in both HIndi and English (with maybe a toggle). Approval approves both of them."** A message shows both languages, by a
   toggle, and nothing goes to WhatsApp until someone approves it on that screen: one approval, for both. A message with one language
   missing cannot be approved. Until WhatsApp itself has passed the new Hindi, its old wording keeps sending. Drawn first.
9. **"no simulation"**: never run the 180-day local run for this work. Every message is proven by its own test, on the real functions with a set clock.

10. **"There is nothing to compare. Switch completely. Show the current workflows as editable flows in the page"** (13:47). No shadow run, no switch a flow. The
    engine replaces the coded timed senders in one pull request (PR 30), and the page opens with every current flow, editable (PRs 31 and 32).

### How clients are kept safe

- **The engine copies what the code does:** waits count from the visit, not from the message before; a nudge whose day has passed is dropped, not sent late
  (`nudges.ts:85`); waits and visit times are read again at each pass, never frozen; each pass takes at most 20 of a kind.
- **Nobody is missed or messaged twice at the switch:** nobody is entered part-way (answer 2, as changed), and a message already sent, of the same kind and
  subject, is never sent again. Only one sender exists for a flow at any time.
- **The way back** is the release before: its senders look for what was already sent, so they carry on without repeats. After ops first publish a change, it is
  to republish the earlier version, or switch the flow off.
- **Twice:** a unique run-and-step key, and the claim on each row (`claimSend`). **Opted out:** consent is checked as each message goes, but by the code that
  writes that kind of message (`underVisitsConsent`, `nudges.ts`), not by `sendMessage` for all: the engine asks it before every step, and a new message's
  general kind does too, by test. **Promotional without the launches opt-in:** refused at saving, publishing and sending;
  what WhatsApp files as marketing counts as promotional whatever ops chose, and if it re-files reworded text as marketing the old words stay.

### Risks, most serious first

1. **Clients messaged twice or not at all at the switch.** The above; the old senders' tests, unchanged, pass against the engine.
2. **A new message escapes consent:** consent, stop link and app alert are set per kind in code, so a general kind has none by default. PR 34 makes
   consent required and refuses a send without it.
3. **The evening lock:** `remindersJob` also fixes tomorrow's technicians (`cron.ts:315`). PR 30 keeps the lock and its order.
4. **No-show evidence:** a no-show ruling relies on the arrival message. It stays in code and locked.
5. **A template fault stops every message:** PR 28 touches all sends. A message whose row is missing or broken goes in the code's text, and ops are
   alerted once (ADR 0435, point 4); the code's texts stay as the way back until PR 33.
6. **Staging submits real templates:** staging's submit is off unless allowed.
7. **Flows stacking on one person:** answer 5. 8. **Database cost:** `query-plans.test.ts`, and rows read a pass. 9. **Personal data:** `flow_runs` joins
   erasure, merging, the data export and the number-change rules in PR 30, not later.

## Not in scope

- Growth's cohort messages, the STOP answer and the after-hours reply (answer 7).
- AI calls: the engine is made ready for them in PRs 29 and 30, and they are built in PRs 36 and 37: [ai-calls-in-flows](2026-12-22-ai-calls-in-flows.md).
- Delaying or re-routing a message that goes at once (answer 1).

## Done when

- Every message sent today is sent by a flow on the page, with the same words, at the same time; no coded timed sender is left.
- A wait, a branch, a wording in both languages, a new message and a new flow are each changed on the page, with no release.

## Questions asked

1. The plan's nine questions, each with a suggestion. **Answer:** "go ahead with the plan and your recommendations except for" 3, 8 and 9, as above.
2. A week's trial beside the old code first? **Answer:** "There is nothing to compare. Switch completely. Show the current workflows as editable flows in the page"

## Open

To check again when each is built:

- **PR 26** (branch read at a90c5e291): changes `chat-opened.ts`, `file-inbound.ts` and `waiting-chats.ts`, so a message from a number someone gave up opens a new chat. The "Replied" branch must follow the person, never the number.
- **PR 26's migrations** 0310 and 0311 clash with main's 0310. Take migration and ADR numbers only after merging main.
- **PR 27:** changes `messageInChat` for a number passed to a new person. Re-read it, and test that a run never follows the number to its new holder.
- **PRs 23 and 24:** look for new shared drawer or table parts, and changes to the recall message.
- **Templates:** re-list every template, `AWAITING_APPROVAL`, `HINDI_APPROVED` and `NEXT_VERSION`, and compare with MSG91's `--status`.
- **PR 33, the stop button:** a send refuses a row that has lost the button that stops messages by comparing it with the code's text, and a missing
  text the same way (`lostItsStop` and `missingFrom`, `src/domain/messages/template-rows.ts`). Once PR 33 takes the code's texts away, both need another
  basis, such as the row's own category: a promotional text with no stop button is never sent.
- **Message kinds and timers:** re-run the flows inventory (written at 4695bae89). The advance link has been added since, and any new kind needs an owning flow.
- **Words page:** see whether production holds edited message words in `word_versions`. MSG91 ignores them today, so PR 28 must not start sending them.
