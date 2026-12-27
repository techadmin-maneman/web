# 0467. A change to a kind of call is tried before calls go by it

- Status: accepted
- Date: 2026-12-27
- Topic: Messages and the CRM
- Builds on [0457](0457-an-agent-for-each-kind-of-call.md), whose agents it rings, and [0465](0465-calls-reviewed.md), whose
  scores it compares.

## Context

A change to a kind's words reached clients as soon as somebody approved it, and nobody had heard it. A flow's own test call
([0441](0441-calls-in-the-flows.md)) rings approved words alone, and keeps nothing.

## Decision

1. **A try is one test call with one caller:** a card one of the team plays on their own phone. Four callers come with each kind that came
   ready, and the rest are kept from real calls in words that name nobody.
2. **No client's call can go by a version not live.** Theirs take the version from `agentsInUse`, which reads the one that is live. A try
   goes by a method of its own, which takes a version by name, and one file may call it.
3. **A try's version is saved at the provider and never made live,** by whoever has the kind's hold, so a try and the job that keeps the
   agents never change one agent at once. Its questions are added beside those calls are read for, each under a mark of its text, and taken
   out by that job once no open call and no open try needs them.
4. **Where a try stands is one value, `call_tries.state`.** Better, worse and the rest are worked out from the rows by
   `src/policy/call-tries.ts`, and kept nowhere.
5. **A score belongs to the words it was given for:** all a version says, and is read and scored by. Its team, its low mark and the answer
   that says a call worked are none of them. The last scored try with a caller counts. Those of a draft are, once it is approved, the ones
   to beat.
6. **Two scores are compared for one caller alone, by one scorecard and the same rules.** The averages come second, over the callers with
   both. A rule broken holds the new words up, whatever the score is compared with.
7. **A try is kept as long as its kind is,** with a copy of its version, as a draft is written over in place. It names no client and holds
   no number.

## Alternatives

- **Going live by itself on a score as good:** a call of a few minutes with one of us is no proof, so a person says yes.
- **A second agent at the provider to try on:** another to keep in step, and what was heard would not be what goes live.
- **Rows in `calls`:** each week, limit, list and record that reads them would have to leave tries out.

## Consequences

- While a try is open, clients' calls of its kind are asked its questions too. The answers are not read.
- Tests: `test/node/policy/call-tries.test.ts`, `test/worker/calls/call-tries.test.ts`, `test/worker/calls/readying-tries.test.ts`,
  `test/node/architecture/tries-alone.test.ts`.
