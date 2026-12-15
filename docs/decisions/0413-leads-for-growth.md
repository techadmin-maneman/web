# 0413. Leads are Growth's until their first fit

- Status: accepted, on the owner's approval of the drawings on 14 December 2026
- Date: 2026-12-14
- Topic: The ops console
- Amends [0407](0407-the-patch-they-wear.md), point 3: the call about a patch that ends is Growth's, two weeks before
- Amends [0131](0131-care-people.md): a lead has no Care person while there is a Growth team, and gets one once fitted
- Amends [0320](0320-lead-stages.md): a lead lost may be tried again on a day, or never contacted
- Amends [0388](0388-every-message-in-the-chat.md): a lead's message rings their owner in Growth first

## Context

Everyone who reached us and was not yet fitted sat among the clients, with nothing to say who was calling them, what had
been said, or when to call next. Care answered their chats, Zoho CRM held a copy nobody worked from, and a lead went
quiet without anyone deciding it should.

## Decision

1. **A lead is anyone on record who was never fitted and is not marked not a client** (`src/domain/clients/leads.ts`). At
   their first fit they leave Leads and get a Care person.
2. **Each has one owner, in Growth**: the active staff holding the Growth role, or one of the business's own that reaches
   Growth at Act, given nationally. A lead is given the one with the fewest still open, within a minute of reaching us; a
   Growth manager may move them. With nobody in Growth a lead waits, and Care answer it meanwhile. The leads of someone
   who leaves wait for another.
3. **Where each stands is read from what happened**: new, trying to reach, in touch, consultation booked, deciding. Only
   lost is said by staff. Nothing is moved by hand (`src/domain/leads/lead-steps.ts`).
4. **When each is contacted next** is the soonest of: the follow-up set with their last contact; the call owed to someone
   who left their details, within 15 minutes of working hours; the answer to a message, by Care's reply time; and two
   weeks before a patch we did not supply ends. One with a visit booked waits for it. A follow-up stands until a visit
   after it is done, so one whose visit is cancelled is called (`src/domain/leads/next-contact.ts`).
   - A call is owed to whoever left their details on the site since we were last in touch, so one who comes back is
     called again. Whoever only tried a look on is called as anyone else is, on the owner's decision of 15 December 2026,
     and Growth's cohorts ([0367](0367-messaging-a-cohort.md)) say so too. Never one who joined a waitlist or wrote to us,
     nor one who sent STOP or asked us not to. The list and the board's task read this from one rule (`owedACallSql`,
     `src/domain/leads/lead-steps.ts`).
   - The call about a patch is done once its task is closed or a contact is logged after it came up.
5. **A contact is logged** with how, what came of it, a note, when next, and what they told us: the patch they wear, the
   city they are in, or why they are lost. After six calls unanswered the console offers Mark lost. The 15 minutes and the
   six are ops' to change.
6. **Lost** is for one of the job sheet's reasons or two of Leads' own, "Never answered" and "Wrong number", which
   technicians are not offered. It takes them off every list. With a day to try again they are open that morning, as a
   follow-up, with why they were lost beside it until the next contact. With "They asked us not to contact them again", our
   WhatsApp messages stop, as a STOP stops them, and they are on no list to call, until they agree again. One who writes,
   calls, books or leaves their details again is lost no more; a lead's STOP on WhatsApp is the same ask, lost or not,
   but for what we call a client about ([0416](0416-the-try-on-notice-tells-of-a-call.md)); what they asked of us stands all the same, and is said on
   their row, their page and the form a contact is logged on. A contact is not logged with one marked lost by someone else
   meanwhile. While the ask stands (`askedNotSql`, `src/lib/asked-not.ts`):
   - Nothing asks for a call to them but a follow-up staff set by hand. None is filled in for them; no patch's call, first
     fit to book, consultation request, made-to-order ask, at-risk client, fit closed without sign-off, low rating, message
     not delivered or question of how they heard of us comes up; no chat, and no alert of a message that
     never went, says to call them; and no day can be named to try
     them again.
   - Three tasks stay, say what they asked, and book nothing: a visit left partly done and a custom piece that arrived, as
     they may have paid for them, and a replacement to order, for the stock.
   - They are still called about a recall of the piece they wear, for their safety; about a visit still to come, its move,
     address, hair details, technician's leave and alerts among it; and about a complaint or a guarantee claim of their own.
   - It is theirs to take back, not ours: by leaving their details on the site once its code has proved the number, as
     anyone can type one; by booking a visit themselves, on the site, in WhatsApp or in the app, there once the booking is
     confirmed; by joining the waitlist inside WhatsApp; or by
     asking in the app for a hair patch made to order. A number typed and not proved is kept as a lead and
     takes back neither the ask nor the no to our messages it left. Staff booking them on the phone does not end it.
   - Zoho's copy is told when they ask: its consent to contact them is taken back. It hears that the ask is over with their
     next lead.
7. **Their chats and alerts are their owner's**: Mine in Messages, and the phone that rings first. After 15 minutes, or
   where the owner has no phone that rings, it goes as any other does. Care may still answer.
8. **Growth's tasks**: new lead to contact, follow-up due, lead to answer, consultation request, first fit to book and
   patch ending soon. Each is its lead's owner's until given to someone else.
9. **The Growth role acts on a lead and on nobody else.** It views clients, as before. A route marked `leadsToo`
   (`src/policy/console-routes.ts`) also lets in Growth at its level while the person the call is about is still a lead,
   which the API looks up each time: their chat, their city, address and patch, why they are lost, and booking them.
10. **A city staff set** for a client, one of ours or elsewhere, is believed over what their visits and pincodes say; the
    address we visit wins over it.
11. **Nothing is downloaded.** A file of everyone's numbers would leave the console's access rules behind.

## Consequences

- Someone who has only written to us is answered in the chat, not called: they have agreed to no call.
- The list reads every open lead at each look and is sorted in the Worker, as when one is contacted next is a rule, not a
  column: 5,000 at most, far above what we hold.
- Zoho CRM goes on getting its copy for a month after this is live, then is dropped.
- One look at the list reads about 45 rows for each person on record, and Tasks 14 for each lead of the last week, which
  the release's soak holds them to (`scripts/lib/usage-budget.ts`); neither figure is printed, as its log is public.
- What was logged goes with an erasure, and moves with a merge. Two records of one person are lost only if the one kept
  was, unless the other came back since or is being followed up; that either asked us not to contact them stands for both. The client's data says
  when we were in touch and what came of it, never staff's note.
- A technician's reason for a consultation that went no further is kept with the visit and marks nobody lost: they are
  Deciding, and Growth's to follow up.
- Tests: `test/worker/leads/leads.test.ts`, `test/worker/leads/lead-rules.test.ts`, `test/worker/leads/lead-back.test.ts`,
  `test/worker/leads/lead-reads.test.ts`, `test/worker/care/message-alerts.test.ts`, `test/node/policy/leads.test.ts`,
  `test/node/database/migration-0284.test.ts`, `test/dom/ops-leads.test.ts`, `e2e/ops/leads.e2e.ts`, `e2e/ops/lead-follow-up.e2e.ts`.
