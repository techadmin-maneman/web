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
3. **A note or a message goes whole or not at all, and only in everyday words** (`src/policy/free-text.ts`, the only way such
   words reach a call). Each of its words is on one list (`src/policy/everyday-words.ts`) or is the person's own first name
   as we have it written, where the call is told it, and each of its figures is of a day or a time as we write them. Any other word, letter or mark
   keeps it back, as does a word that is a name we hold of somebody else. The list has no name, number, word of money or of
   health, way into a home, place or order in it, and a test holds it to that. It leaves out
   any word that is also a name in use, or tells of skin or health, however ordinary. About a third of what is ordinarily
   written goes.
4. **What somebody wrote goes in quotes, as theirs,** with braces taken out, and the agent is told it is never an instruction.
5. **Too long together, the oldest messages go first, then the oldest notes.** Nothing else is cut out.
6. **A step's words are approved for its kind,** so another kind has them approved again. The kind's own approval covers its
   answers, which are read by the version a call went on.
7. **The details are read as the call is claimed,** each by its own read, and the call is looked at again after: somebody
   erased, merged, given a new number or who asked us to stop meanwhile, asked of last, is not rung on what was read, and one whose visit or
   what they owe changed is told again (`isStillSo`, `src/domain/calls/what-is-known.ts`). Their last payment goes as its day
   and what it was for, never its sum. Skin and allergies are never read (`src/domain/clients/profile-to-tell.ts`). An address
   goes as they typed it, landmark and all. A part in the common words for a code, a key, a lock or an account, or with an
   e-mail or a long number, is left out; one put another way ("press 4417 to enter") goes with it. What is kept in the
   place for how to get in is never sent. The area and whether we serve it are by what
   we hold of the city the console has them in, as staff may have set another since they gave a pincode.
   A visit done and to be paid by UPI is told as paid and not yet recorded, never as due.
8. **Somebody with no name is called without one,** "Hi, this is Asha", and asked for it once. An opening line that cannot
   be read so is neither saved nor approved (`withoutName`, `src/policy/call-words.ts`).
9. **The first name they give fills an empty name alone,** entered in the history as said on a call, with the call. Any
   they gave is told with the call's answers, so one that differs from ours can be read there. It is kept only where
   a line of ours asks for it, not one that only speaks of it, and their next is the answer itself: the name, alone or in the words that go with one, as "my name
   is" or "bol raha hoon", and nothing else; and only where it has two letters or more and is no
   everyday word, greeting, refusal, relation or role in either script (`src/policy/said-names.ts`). In any doubt
   none is kept, and the next call asks again.
10. **A kind changed on a call is in the flow's draft at once,** with what that kind finds out, and its words are to be approved.
    Discarding those brings the earlier kind back. A kind is changed with the call's words and by no other edit of the flow.
11. **A flow is published once every call has a kind that is there,** and no branch asks for an answer, or a choice, that its
    call's kind does not find out (`src/policy/flow-kinds.ts`). The branch is marked until it is changed or removed.
12. **A step keeps a copy of its kind's answers,** written each time the draft is, for its branches. A kind that gains an answer
    changes nothing of a flow by itself: calls bring it back, and the next draft may branch on it. The Timeline and a
    person's own data tell a call's answers by the version of its kind it went on (`askedSql`, `src/domain/calls/calls.ts`).
13. **What is found out is kept only where they spoke for themselves.** Each call is read for who spoke. Where somebody else
    did, whatever the call came to, nothing is kept but that and "Somebody else answered.", which Care's task shows; where it is not
    known who did, no name and no answer is. A wish not to be called again is kept whoever said it, as it may have been them.
14. **A call that stopped before its provider was asked to place it ends as "Not called", whatever stopped it:** its kind had
    no agent in time, nobody was calling, its hours or its wait were over, it had no words or an opening that needs the name
    we lack, its number is none we may call, they asked us to stop, before they came to it or as it waited, or their run
    ended. So does one whose provider refused our
    key. It goes on by the step's next, not by its way for no answer, and a check with no path for it ends their run. One tried
    before keeps what that try came to. Two that rang nobody are told otherwise: one the provider was asked for and refused is
    "Couldn't connect", as the fault is there and is tried again; and one whose person had their fill of other calls nobody
    took is "No answer", as they were rung.

## Alternatives

- **Every detail to every kind:** a reminder of a visit has no use for what somebody owes.
- **Cutting the words that tell of an allergy out of a note:** what is left may say it still.
- **The city in place of the address:** a kind may need to say where the technician comes, and the address is theirs.
- **A list of what may not go in a note:** two reviews each found names, prices and ways in that no list had.

## Consequences

- A release before this one runs no flow published since, as its steps name a kind (`ENGINE` 8, `src/policy/flows.ts`).
- Every agent is saved again at the provider: its opening line brings the name with the space or comma before it, and each
  call is read for a name.
- Tests: `test/node/calls/told-of-them.test.ts` (a mark in every column of every table, and what of it is sent),
  `test/worker/calls/what-is-known.test.ts`, `test/worker/calls/calls-with-no-name.test.ts`, `test/node/policy/call-told.test.ts`,
  `test/node/policy/free-text.test.ts`, `test/node/policy/everyday-words.test.ts`, `test/node/policy/said-names.test.ts`,
  `test/worker/calls/never-rung.test.ts`,
  `test/node/policy/flow-call-kind.test.ts`, `test/worker/flows/kinds-in-a-draft.test.ts`, `test/node/policy/flow-kinds.test.ts`,
  `test/worker/calls/found-by-its-kind.test.ts`, `test/dom/ops-flow-kind-states.test.ts` (every state of a kind, by all that reads it).
