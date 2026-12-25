# 0457. Each kind of call has an agent of its own, kept in step by our code

- Status: accepted
- Date: 2026-12-25
- Topic: Messages and the CRM
- Amends [0441](0441-calls-in-the-flows.md): point 4, as an agent carries our words, and no longer waits for each call to bring them;
  and points 5 and 9, as a call whose placing was never answered is looked for, and holds the next one.

## Context

One agent, set up by hand at the provider, placed every call, and held no words of ours ([0441](0441-calls-in-the-flows.md), point 4).
Kinds of call ([0453](0453-kinds-of-call.md)) and the library ([0454](0454-the-call-library.md)) are now ours, and nothing took them there.
The provider had also stopped giving results in the shape we read, so an answered call would have ended as not known, and a wish not to be
called would have stopped nothing.

## Decision

1. **One agent for each kind, in each environment, made and changed only by our code.** Its name is ours and says the environment and the
   kind. An agent on the account with any other name is never changed, deleted or told of: the provider's list is read before each change, so
   one of ours renamed there is left alone, and another is made.
2. **An agent carries the kind's approved version and the texts in use of its files.** A hash of all that is sent says whether anything
   changed: where it is the same, nothing is sent.
3. **A change is saved as a version, then made live.** A change that stops goes on from the step it stopped at, and calls keep the words before.
   Once it is live the agent is in step: the questions of the words before are taken out after, and one that can't be is no fault.
   What a call is read for has no versions at the provider, so each question is named by its key and a mark of its text: one asked another way
   is another question. The new go in before the words are live. The old come out once no call that went on them is open, or after three days.
   A call keeps its kind's version from the moment it is claimed, and is read by that version's questions alone.
4. **One kind at a time**, held by one job, as a minute's run may make 40 outside calls. It takes 25 of them at most.
5. **No call is placed that a wish not to be called would not be heard on.** Each minute that has calls of a kind to place asks the provider first,
   in one outside call, whether that question is there and read after every call. Answers come back by name, so where the provider holds
   several by that name, each must be ours. Where one is not, the kind's calls wait until it is, which the daily check sees to, and the page says
   so; where the provider does not say, or leaves a part of it out, they wait for the next minute. The kinds are asked before the minute's
   calls are picked, so one that waits takes no other's place. A test call to a member of staff is asked about first too.
   **A call that rang, and whose placing was never answered, may hold such a wish too.** No webhook tells of it, so it is looked for in the
   provider's list of that agent's calls, by our reference, or by the number and the minutes it was claimed in where none is given back.
   Found, it is read as any other. Where several may be it, or the list has more than it shows, it is not guessed at. Until it is read, or Care
   have reached them, we send that person only what is about a visit booked, their money or their safety, or what they asked for: they may have
   told us to stop. Every other message waits, and every other call. Each kind of message says which it is (`src/config/message-kinds.ts`). The
   same holds for one placed that is not read yet. Ops' own words about a visit go only while the visit they are about stands and is still to come.
   **One a call held goes within minutes of the hold ending**, while the hours for promotions are open, or as they next open. Until they have
   opened once a day or some hours on is not late, though a visit begun or its next message due still ends it; held past that, it goes by its step's own times. Another message of its flow that
   went meanwhile stops it, where its step says one within so many hours does. It is asked everything again as it goes, and one that asks them to book goes to nobody who booked since. One no call held goes as it always has.
   Whether a call holds it is asked before consent is read, as the call's end and the wish are written together. The write that claims a message
   to send asks once more whether a call holds it, they still agree, they have asked us to stop, or they were erased.
   The call is never placed again. The hold starts as the call is placed, before Care's task opens: half an hour after one never answered, a day
   after one placed, as most are read by then. It ends once the call is read, Care have reached them, their wish is on record or somebody closes
   the task. Care's tick about a patch, or a number found to be somebody else's, stops our calls alone, so it ends neither the hold nor the task.
   **A call names its agent and the version live as it is placed**, and keeps its kind and the kind's version. One whose kind has no agent
   ready waits, for as long as its step does. One the provider answers has no such agent is given back, its try unspent, and its kind's calls
   wait for the daily check. One refused as our key is no longer taken is given back too, and tried each minute, with one alert. None is
   placed to someone with no first name where the kind's opening line or brief, or a file its agent carries, says one
   ([0443](0443-messages-and-calls-ops-write.md), point 8).
6. **Once a day each agent is read back, and held against what its calls go by now**, whatever its next change is in: on its way, half made,
   refused or too long, or its kind retired. What somebody changed there is put back in the same look, its questions first, and kept to read. That
   takes in what was added: a tool, a language, a rule that skips some calls, another model or address its talk would go to. Its questions are
   always put back, among them the one that hears a wish not to be called, and its words where they can be made again to the letter, which the
   hash says. An address its calls are sent to as they end is taken away each day whatever is read back, as the provider does not say it shows
   one. One deleted is made again by the next runs, and one of ours made twice is deleted, each with an alert. A retired kind's agent is deleted
   after 30 days. A check that could not be finished stays due that day. An alert says so once the provider has not answered for an hour, and at
   once where it no longer takes our key. A step it refuses is told of as that, and the agent is not asked of again until the next day.
7. **Results come back under our own keys**, in three categories: what the call came to, the kind's answers, and its scorecard. Each is
   checked against its type. What is missing, skipped or does not fit is not known, and the call and its other answers stand.
8. **Keeping agents and placing calls are two settings.** `CALL_AGENTS_PROVIDER` has the agents kept while `CALLING_PROVIDER` is `none` and nobody
   is called. A provider that places calls must be the one that keeps the agents.
9. **The console says how an agent stands only where it matters**: a badge while calls do not go by what was approved, and a notice with its
   one act where somebody has something to do. A brief has a limit well under an agent's, so an agent too long is told of as its library files,
   with the longest to open. In the list, what a draft waits for is said first: approved, it takes the place of what was refused. The approved version is said to be on calls only while its agent has it, and an
   agent is up to date only once what somebody changed of it is put back. What was changed at the provider can be used as a draft, which is approved like any other. An
   agent has the price files beside its brief, so words changed there that may hold a price are only said to be changed: whoever sees a kind
   may not see prices ([0454](0454-the-call-library.md), point 6). Of a setting that may hold somebody's key, only the names are kept.

## Consequences

- `CALLING_AGENT_ID` is gone.
- No call can be placed until a flow's step names its kind.
- The provider's API has no way to set the header its webhook brings, so none is set: each call is read on a timer.
