# 0453. Ops set up the kinds of call, and approve each change

- Status: accepted
- Date: 2026-12-24
- Topic: Messages and the CRM

## Context

A call carried its flow step's words alone ([0441](0441-calls-in-the-flows.md)). Nothing said what a call of its sort is
for, what it finds out every time, what it may be told of the person, or how it is judged afterwards.

## Decision

1. **A kind of call is a record with versions.** A version holds its opening lines in English and Hindi, its brief, the
   answers it finds out, its scorecard, the person's details it is told, whether it books or moves, its model, its voice
   and the team that reviews it. Its name is the record's own.
2. **A change waits as a draft; calls go by the newest approved version.** An approved version never changes, so a past
   call can always be read by the one it ran on. One approval covers everything, by one person, who may have written it.
3. **Every write names the revision it was made over.** Of two people at once, one is refused and shown what the other
   did. A write also asks again, in SQL, that the kind is still that team's and not retired.
4. **Five kinds come ready, as drafts.** The migration has their names, teams, answers, details and picks, and never a
   brief or an opening line: a migration is public and cannot be edited.
5. **The team that has a kind changes and approves it:** Growth's by whoever manages Growth, Care's by whoever manages
   clients and care. A change of team is approved by the team it leaves.
6. **The details are a fixed list.** Skin, allergies, and any card or bank detail are not on it, so no kind can pick one.
7. **An answer keeps its key** as its name changes. One taken out, given another type or left with fewer choices is
   refused at approval while a flow branches on what goes. A kind a flow uses is not retired, and the kind that answers
   our line never is.
8. **A call's score is the points given out of those possible, to 100:** yes 2, partly 1, no 0, and "not known" left out.
   A broken rule makes it 0. Below the kind's own number it is low.
9. **Voices and models are picked by our own names for them.** Which of the provider's each one is belongs in the
   provider's own file.

## Consequences

- No call goes by a kind yet: a flow's step names one, and an agent carries it, in later changes.
- A flow's step will name its kind as `call_kind`, which `src/domain/calls/kind-uses.ts` reads already.
- A kind's name cannot be changed once it is added.
