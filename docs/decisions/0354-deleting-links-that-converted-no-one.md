# 0354. Deleting a campaign link that converted no one

- Status: accepted, on the owner's ruling of 2 December 2026
- Amends [0283](0283-changed-and-deleted-while-unused.md) on when a campaign link may be deleted
- Date: 2026-12-02
- Topic: Platform

## Context

A campaign link could be deleted only while nothing named it: no visit through it and no cost on it (0283). A link
opened once, by the person who made it to try it, or by a passer-by, could then only be retired, and stayed on the list
for good. The owner asked for "the option to delete campaigns with no conversions", and ruled that a cost still on a
society's link keeps it.

## Decision

1. **A link may be deleted while it has converted no one**: nobody who came through it has left their details, and no
   cost stands on it. Visits alone no longer keep it.
2. **Its visits stay**, as visits from where their tags say: each lets go of the link and, where it was the link's, its
   society's code, and its channel is worked out again without them (a friend's or a partner's code it carried stays).
   A cost taken off Spend lets go of the link too.
3. The delete is all or nothing: should someone who came through it leave their details, or a cost be put on it, as it
   is deleted, nothing changes, and the console says to retire it instead. The audit entry says how many visits came
   through it.

## Consequences

- A visitor who came through a deleted link and books later is put down to their visit's tags (a society's poster
  still to Society activations), not to the link, which no figure shows any more.
- The link's address and code no longer answer: the address opens /book with nothing, and the code counts as none.
- Tests: `test/worker/attribution/chats-calls-links.test.ts` ("a campaign link").
