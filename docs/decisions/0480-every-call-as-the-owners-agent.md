# 0480. Every call speaks as the owner's own agent does

- Status: accepted
- Date: 2026-12-30
- Topic: Messages and the CRM
- Amends [0453](0453-kinds-of-call.md): point 9, as a kind begins with a voice.
- Amends [0454](0454-the-call-library.md): points 8, 9 and 10, as the brand tone goes to every kind.
- Amends [0457](0457-an-agent-for-each-kind-of-call.md): point 2, as an agent carries it too.
- Amends [0471](0471-what-a-call-to-us-comes-to.md): point 5, as a lead who says yes to a call back is Care's.

## Context

The owner set up an agent of his own at the calling provider, and tuned how it speaks, listens and waits until a call went as he
wants. The agents our code makes ([ADR 0457](0457-an-agent-for-each-kind-of-call.md)) had another voice and mostly the provider's own
settings. How he has it speak is the brand's voice, which is kept out of this repository, as it is public
([ADR 0454](0454-the-call-library.md)).

## Decision

1. **Every agent of ours has his settings**, in both of its languages: the voice and its tuning, how our name is said, how it listens and
   when a turn is over, what may interrupt it, how it asks whether somebody is still there, and how long a silence and a call may be. They are
   in `src/providers/calling/bolna-agents.ts`, and `test/worker/calls/agents-at-the-provider.test.ts` holds each value.
2. **His model is replaced by the nearest one.** GPT-4.1 mini stops on 31 December 2026, so an agent has GPT-5.4 mini, which takes no
   temperature but 1. The provider moves agents to Gemma 4 by a tool of its own, and names no model for its API.
3. **What the provider's API does not document is not sent.** The runbook lists those settings, to be read back from the first agent.
4. **A file whose role is brand tone goes to every kind of call**, picked or not, so how we speak is one text in one place. It counts in what
   a kind's files may be together. It can be retired while kinds have it, and then leaves every agent. A pick of one counts nowhere: not
   as it is retired, nor on a kind's page, in its approval or its length. The pick stays in the version, and counts again if the file is given
   another role.
5. **Lines for booking a demo are a file of their own**, script suggestions, picked by the kinds that are for booking one.
6. **A kind begins with his voice, and every kind kept takes it.** No voice in a row stands for it, so a release that does not know the voice
   can still read every kind.
7. **An agent with no booking tool says so.** It never says a visit is booked, held or will be confirmed: it notes the day and time, and
   offers a call back from our team. A yes to that is "asked for a person", on a call we place and on one to us, so it is Customer Care's
   task, whatever time they gave for it. A call they asked to have at another time is still `call_later`.

## Consequences

- No agent has his way of speaking until both files are in the library, and nothing on screen says they are missing. The runbook has them put in
  before agents are switched on.
- An opening line written for another voice keeps the name it says.
- A changed brand tone reaches every kind at once, untried, as any file of the library does.
- Whoever manages either team's calls may add, change or retire the brand tone, as they may any file the other team uses. Each act is in
  Activity, and a file retired can be brought back.
- The part on visits goes from a kind once its agent has the tools to book.
