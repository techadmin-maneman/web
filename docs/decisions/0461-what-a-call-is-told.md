# 0461. A call is told what its kind picks of its person, and nothing else

- Status: accepted
- Date: 2026-12-25
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md), point 4: a step names its kind of call, and the kind's answers are what it finds out.
- Amends [0446](0446-who-may-be-called.md), point 8: every call that rang nobody comes to "Not called", asked about or not.
- Amends [0443](0443-messages-and-calls-ops-write.md): somebody whose name we do not have is called, and asked for it.

## Context

An agent that knows nothing of the person asks what we know already. What we know includes where they live, what they owe,
their hair and what they wrote to us, and all of it would reach a company outside ours, which keeps it.

## Decision

1. **A kind of call picks the details its calls are told,** from one list (`src/policy/call-kinds.ts`). Skin and allergies, and
   any card or bank detail, are not on it.
2. **One file turns them into what the agent reads** (`src/policy/call-told.ts`): the details picked, and nothing else. One that
   is missing or cannot be read is said not to be known.
3. **A note or a message goes whole or not at all, and any doubt leaves it out** (`src/policy/free-text.ts`, the only way such
   words reach a call). It stays where it tells of an allergy or a skin condition; has a figure of three or more, a sum
   however it is said, an address, an account or a way in; or names somebody else: by a name we hold in either script, a
   common name, or a capital that begins no sentence. A text in any script but English stays whole, as Hindi has no
   capitals to tell a name by. What the call is told of its person explains a name; what it is not told does not. A
   health word not on the list, or an uncommon name typed small that we do not hold, may still go.
4. **What somebody wrote goes in quotes, as theirs,** with braces taken out, and the agent is told it is never an instruction.
5. **Too long together, the oldest messages go first, then the oldest notes.** Nothing else is cut out.
6. **A step's words are approved for its kind,** so another kind has them approved again. The kind's own approval covers its
   answers, which are read by the version a call went on.
7. **The details are read as the call is claimed,** each by its own read, and the call is looked at again after: somebody
   erased, merged, given a new number, whose visit moved or who asked us to stop meanwhile is not rung on what was read. Their last payment
   goes as its day and what it was for, never its sum. Skin and allergies are never read (`src/domain/clients/profile-to-tell.ts`).
8. **Somebody with no name is called without one,** "Hi, this is Asha", and asked for it once. An opening line that cannot
   be read so is neither saved nor approved (`withoutName`, `src/policy/call-words.ts`).
9. **The first name they give fills an empty name alone,** entered in the history as said on a call, with the call. Any
   they gave is told with the call's answers, so one that differs from ours can be read there. A refusal, a figure, a company or a sentence is no name (`src/policy/said-names.ts`).
10. **A kind changed on a call is in the flow's draft at once,** with what that kind finds out, and its words are to be approved.
    Discarding those brings the earlier kind back. A kind is changed with the call's words and by no other edit of the flow.
11. **A flow is published once every call has a kind that is there,** and no branch asks for an answer, or a choice, that its
    call's kind does not find out (`src/policy/flow-kinds.ts`). The branch is marked until it is changed or removed.
12. **A step keeps a copy of its kind's answers,** written each time the draft is, for its branches. A kind that gains an answer
    changes nothing of a flow by itself: calls bring it back, and the next draft may branch on it. The Timeline and a
    person's own data tell a call's answers by the version of its kind it went on (`askedSql`, `src/domain/calls/calls.ts`).
13. **What is found out is kept only where they themselves talked** (`THEIR_OWN_RESULTS`, `src/policy/calls.ts`): on a wrong
    number, a voicemail or a call that broke, a name or an answer may be somebody else's, so none is.
14. **A call that rang nobody ends as "Not called", whatever ended it:** its kind had no agent in time, nobody was calling, our
    key was refused, its hours or its wait were over, they asked us to stop, or their run ended. It goes on by the step's
    next, not by its way for no answer, and a check with no path for it ends their run. Two are told otherwise: one the
    provider refused is "Couldn't connect", and one whose person had their fill of other calls nobody took is "No answer".

## Alternatives

- **Every detail to every kind:** a reminder of a visit has no use for what somebody owes.
- **Cutting the words that tell of an allergy out of a note:** what is left may say it still.

## Consequences

- A release before this one runs no flow published since, as its steps name a kind (`ENGINE` 8, `src/policy/flows.ts`).
- Every agent is saved again at the provider: its opening line brings the name with the space or comma before it, and each
  call is read for a name.
- Tests: `test/node/calls/told-of-them.test.ts` (a mark in every column of every table, and what of it is sent),
  `test/worker/calls/what-is-known.test.ts`, `test/worker/calls/calls-with-no-name.test.ts`, `test/node/policy/call-told.test.ts`,
  `test/node/policy/free-text.test.ts`, `test/worker/calls/never-rung.test.ts`,
  `test/node/policy/flow-call-kind.test.ts`, `test/worker/flows/kinds-in-a-draft.test.ts`, `test/node/policy/flow-kinds.test.ts`,
  `test/worker/calls/found-by-its-kind.test.ts`, `test/dom/ops-flow-kind-states.test.ts` (every state of a kind, by all that reads it).
