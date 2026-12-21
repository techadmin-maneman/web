# 0433. Whoever wrote to us first is called, until they write back

- Status: accepted, on the owner's approval of the tech plan for the week of 21 December 2026 (ask 37) and of the
  drawings on 21 December 2026
- Date: 2026-12-21
- Topic: The ops console
- Amends [0413](0413-leads-for-growth.md), point 4: one who wrote to us first on WhatsApp is owed a call; point 3: they
  are in touch once they write back after we reached out, or once a call where we spoke with them is logged

## Context

A lead who wrote to us first on WhatsApp was owed no call, as one who only wrote had agreed to none. They showed In
touch as soon as anyone replied once in their chat, and then dropped off every list unless someone set a follow-up by
hand. One reply is not a conversation: most never wrote again, and nobody called them.

## Decision

1. **A lead who wrote to us first on WhatsApp is owed a call**, from their first message, due by the call task's own rule
   (fifteen minutes of Care's hours), as one who left their details on the site is. "Wrote first" is a lead whose record
   came from a WhatsApp message and who never left their details on the site; one who did is called by the site's rule.
   One who wrote on Instagram is not: we have no number to call.
2. **What the call rests on**: their own message to our business number about our service. Writing to a business asks
   for an answer, and a call is one. That permission ends when they send STOP or tell us not to call, as staff note it
   (`askedNotSql`, `src/lib/asked-not.ts`), and with it the call task: none is made, and one open closes. Turning our
   WhatsApp messages off ends it too, as it does for anyone.
3. **The call stays owed through our messages and calls nobody answered.** It is done, and they are In touch, once they
   write back after one of us reached out (a message somebody wrote, or a call logged), once a call where we spoke with
   them is logged ("Spoke", "Call later" or "Not interested"), or once they come to a visit. One who is lost or has a
   visit booked is owed none, as anyone else.
4. **Leads and the board read this from one rule**, `owedACallSql` (`src/domain/leads/lead-steps.ts`), and where each
   stands from `stepSql` beside it. The steps of those who left their details on the site are as they were.
5. **The exit**: the call task their own message clears is recorded as "They wrote back", and one their STOP clears as
   other, both by System ([0434](0434-task-exits.md)); one a logged call clears is "Call logged", by whoever logged it.

## Consequences

- Growth has a call task for each WhatsApp lead until the lead answers, beside the task to reply to their chat. Replying
  closes the chat task alone; the call stays until they write back or a call reaches them.
- A WhatsApp lead with a reply from us and nothing since now shows Trying to reach, not In touch.
- Their messages are read for each Leads look and board read. A look at Leads, with the follow-ups a message answers
  ([0434](0434-task-exits.md)), measured 53 rows a lead with a full history, and its budget is 56
  (`scripts/lib/usage-budget.ts`).
