# 0465. Every answered call is scored, reviewed by its team, and counted in its week

- Status: accepted
- Date: 2026-12-26
- Topic: Messages and the CRM
- Amends [0453](0453-kinds-of-call.md), point 1: a version also holds the answer that says a call worked.

## Context

A kind of call has a scorecard ([0453](0453-kinds-of-call.md)) and the provider answers it, but nothing kept the answers. Nobody could
say whether a call went well, or whether a kind of call does what it is for.

## Decision

1. **A call keeps how it was first scored, and nothing writes over that.** Each line's answer, each rule broken and the reason the
   provider's reader gave are on the call. How it stands now is kept beside it, and each review is a row of its own.
2. **An answered call waits for the team that reviews its kind:** rules broken first, then low scores, the lowest first, then those not
   scored, then the rest, the newest first. Voicemail, no answer and a call never placed do not.
3. **Agreeing, or changing a line or the rules, is a review, and takes the call off the list.** A note, or a caller kept, does not, so
   neither waits for the call to be read or drawn first: each is sent as it is pressed, and what others said meanwhile is told after. A
   reviewed call can be changed again by anyone in its team.
4. **A review is of the call as it was shown, and names how many it was made over.** Of two people at once the first counts. The second is told each line and rule changed
   since the call was opened, by whom and why, before their own is laid over it, and what they left alone stays as the first put it.
   A change of their own, from another tab, is drawn and named to nobody: what they say then waits for another press all the
   same. Where an answer was lost the call is read again at once, and a review found on it, with none after it, is theirs and
   done. Where that read is lost too, the next press reads it before anything else, even one that would change nothing. A call nobody
   had reviewed as it opened stays theirs to agree with until a review of their own is on it, whoever else was first. What others
   said is told whenever a newer call is drawn, whatever brought it, the page's own read too. One sent twice is kept once, and one that would change nothing is refused, but for another reason for a line they were the last to change: that is kept as a review of its own. Each write asks again that
   the call is still its team's and in their cities, and answers with nothing: a write's answer is kept for a day, where an erasure
   would leave what was said on the call. The log of who opened what names each call opened, and so its person.
5. **A team sees the calls of its own kinds, what was said on them included, and no others,** each person in the cities their role is
   given in. Whoever reviews for one team reads that team's alone, though their role looks at the other's clients; whoever only looks
   reads both. A kind that changes team takes all its calls with it. This is all that Growth's reading of transcripts grows by.
6. **Where somebody else took the call it is not scored,** as nothing of their talk is kept
   ([0461](0461-what-a-call-is-told.md), point 13).
7. **A week is Monday to Sunday in India, and a call counts once,** on the day it was first placed, so another try never moves it out of
   a week already told. One the provider would not take is not placed. The average is of the scores as they stand; a call not scored is left out.
8. **"It worked" is one of the kind's own answers,** chosen on the kind and kept with its version. Each call goes by the answer chosen in
   the version it was made on, and is counted among those alone: with none chosen it is blank, and a week in which the choice changed
   has a line for each. It is kept beside the version's shape, not in it, as the release before reads that whole and refuses a key it
   does not know.
9. **The cost is as the provider reports it,** in US cents, all tries together. We turn it into rupees nowhere.
10. **An erased person's calls and reviews go. A tally of each call stays:** its kind, day, city, answers, score and cost, and nothing of
    whose it was. Two triggers take a call's reviews out with it and move them with it, an exception to
    [0199](0199-derived-state-in-the-domain.md): a release that knows nothing of reviews still erases and merges people.
11. **A caller kept from a call is a card of its kind's,** in words of ours. It names no call, so it outlives it. One is refused where a
    word is written as, or across English letters and Hindi sounds as, the person's name, the one they gave on the call or a place we
    have of them, or where it has a long number, in figures or in words, English or Hindi. Times and round amounts in
    figures, as "10:30" and "2,00,000", are let through. A name or a number spelt some other way, or a place we do not have, can get
    through: whoever keeps the card reads it first.
12. **Each Monday morning the team that reviews a kind is told its week in a line:** calls, average score and rules broken, the kind by
    its ID and nobody by name. The next Monday's closes it.
13. **A score is a machine's judgement of our own agent.** Nothing is done to a client by it.

## Alternatives

- **A quote from the call under each answer:** the provider documents a reason and no quote, so the reason stands alone.
- **The questions callers ask most:** they come as free words, and putting like with like needs a reader of our own.
- **Writing the new score over the first:** nobody could then tell how often the first is wrong.

## Consequences

- A kind approved before this has no answer that says it worked until somebody chooses one and approves it.
- The provider's documentation gives rates in US dollars and costs in cents, and does not say in so many words that those are the same
  money: the first real call is to be held against the account.
- Tests: `test/node/policy/call-reviews.test.ts`, `test/node/policy/kept-callers.test.ts`, `test/worker/calls/calls-reviewed.test.ts`,
  `test/worker/calls/call-reviews-routes.test.ts`, `test/worker/jobs/call-week-jobs.test.ts`,
  `test/worker/calls/reviews-by-chance.test.ts`, `test/worker/calls/many-calls.test.ts`, `test/dom/ops-calls.test.ts`.
