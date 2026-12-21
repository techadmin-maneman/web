# A logged call closes the WhatsApp reply task

- **Asked:** "Logged call closes the WhatsApp reply task" (the heading of ask 12 in the owner's tech plan for the week
  of 21 December 2026; the asks were confirmed one by one with the owner on 18–19 December)
- **Area:** API, console
- **Size:** S

## Means

When ops log a call with a lead, the "reply owed on WhatsApp" task for that lead closes too, as the new-lead call task
already does.

## Now

- Logging a contact already clears a lead's new-lead call task (`test/worker/leads/lead-rules.test.ts`, line 199, "goes
  once they are called, answered, booked, seen, fitted or lost") and sets or drops their follow-up in its place
  (`src/domain/leads/lead-contacts.ts`, `followUpAt`).
- It doesn't close the "reply owed on WhatsApp" task: `LEAD_CHATS` (`src/domain/leads/lead-tasks.ts`, line 75) lists a
  lead's chat while it waits on us (`waitsOnUs`, `src/domain/care/waiting-chats.ts`), until we send a message.

## Change

- A logged call also closes the WhatsApp reply task for that lead.

## Not in scope

- The call task for leads who write to us first (ask 37, the same PR).
- Closing the reply task for clients who are not leads, or by anything other than a logged call.

## Done when

- A test shows a lead with a reply owed, a call logged, and no reply task left on the board.

## Questions asked

1. Confirmed one by one with the owner on 18–19 December 2026 and written up as ask 12 of the tech plan for the week of
   21 December 2026. **Answer (the plan's heading for the ask):** "Logged call closes the WhatsApp reply task"
2. Said back: logging a call with a lead closes their "reply owed on WhatsApp" task, as it already closes their call
   task. Is that right? **Answer:** the owner approved the whole plan: "Implement this tech plan", then "Yes, two at a
   time" (20 December 2026)

## Open

- Built in PR 15 with asks 23 and 37; PR 15 needs PRs 3 and 5 merged first: PR 3's date range for ask 23, and PR 5's
  Timeline, whose task lines ask 23
  finishes with how and who.
- The plan also cites `test/worker/leads/lead-back.test.ts` line 137 as proof; on `origin/main` that line tests that a
  logged contact closes the call before a hair patch ends, not the follow-up.
