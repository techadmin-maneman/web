# 0461. A call is told what its kind picks of its person, and nothing else

- Status: accepted
- Date: 2026-12-25
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md), point 4: a step names its kind of call, and the kind's answers are what it finds out.

## Context

An agent that knows nothing of the person asks what we know already. What we know includes where they live, what they owe,
their hair and what they wrote to us, and all of it would reach a company outside ours, which keeps it.

## Decision

1. **A kind of call picks the details its calls are told,** from one list (`src/policy/call-kinds.ts`). Skin and allergies, and
   any card or bank detail, are not on it.
2. **One file turns them into what the agent reads** (`src/policy/call-told.ts`): the details picked, and nothing else. One that
   is missing or cannot be read is said not to be known.
3. **A note or a message goes whole or not at all.** One that tells of an allergy or a skin condition, says a price, or names
   somebody else is left out. The first is a match on a list of words, so one put another way may still go.
4. **What somebody wrote goes in quotes, as theirs,** with braces taken out, and the agent is told it is never an instruction.
5. **Too long together, the oldest messages go first, then the oldest notes.** Nothing else is cut out.
6. **A step's words are approved for its kind,** so another kind has them approved again. The kind's own approval covers its
   answers, which are read by the version a call went on.

## Alternatives

- **Every detail to every kind:** a reminder of a visit has no use for what somebody owes.
- **Cutting the words that tell of an allergy out of a note:** what is left may say it still.

## Consequences

- A release before this one runs no flow published since, as its steps name a kind (`ENGINE` 8, `src/policy/flows.ts`).
- Tests: `test/node/policy/call-told.test.ts`, `test/node/policy/flow-call-kind.test.ts`.
