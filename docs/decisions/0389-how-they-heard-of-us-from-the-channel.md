# 0389. How they heard of us, from the channel

- Status: accepted, on the owner's approval of 13 December 2026
- Date: 2026-12-13
- Topic: Platform
- Amends [0288](0288-attribution-and-conversions.md) on when ops ask how a client heard of us

## Context

A client's page keeps two things apart: the channel their touches give, and what they say when asked how they heard of
us. The second stood at "Not asked yet" for leads who plainly came from a Meta ad or a society event, and the Tasks
board asked Customer Care to find out what we already knew.

## Decision

1. **The channel fills it where it leaves no doubt:** a Google ad, search or Maps is Google; a Meta ad, Instagram or
   Facebook; a society's link, Society event; a friend's invite, Friend or family; a partner's code or poster, Salon or
   partner. Direct, WhatsApp, a call, a social post and another site say only how someone reached us, so they are asked.
2. **It reads "· not asked" until they are.** A client added on a call was asked on it, so theirs reads as told, in the
   call's own words where the list has no such answer: "Already knew us", "Social media".
3. **Nothing is written.** It is worked out as the page is read (`src/policy/heard-from.ts`). Care's answer always
   stands over it, and the Funnel counts only what clients told us, on the call that brought them too.
4. **The Tasks board asks only where neither the channel nor that call says.**

## Consequences

- A Google ad may run on YouTube, which is an answer of its own: such a lead reads as Google unless Care change it.
- "Organic search" holds every search engine, and so does "Searched online" on a call: both read as Google, which nearly
  all of them are.
- The Funnel counts "Already knew us" and "Social media", said on a call, under Other.
- A channel put right, as by a friend's code that came before booking, puts the answer right with it.
- Tests: `test/node/policy/heard-from.test.ts`, `test/dom/ops-attribution.test.ts` and
  `test/worker/attribution/chats-calls-links.test.ts`.
