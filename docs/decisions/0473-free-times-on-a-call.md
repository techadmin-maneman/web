# 0473. A call can be offered the free times for a demo

- Status: accepted
- Date: 2026-12-28
- Topic: Messages and the CRM
- Amends [0472](0472-the-main-line-answered.md): the answer as a call comes in has a reference of ours for the call.

## Context

Somebody on a call with the assistant who wants a demo is passed to Care, or sent to the site. To offer a time the assistant has to ask us
during the call, for the person it is speaking with and nobody else, and the provider's documents say neither how long it waits for an answer
nor that its own ID of the call comes with the question. They do say that what we gave as the call began is handed back.

## Decision

1. **Each call has a reference of ours.** One we place has had one. One made to us is given its own as the provider asks what its agent is told, and none
   where the call could not be written down.
2. **Whose call it is, our record of it says.** A request (`POST /api/hooks/calls/times`) can name no person, number or visit. A reference of no call,
   of one that is over or settled, or of one that began over half an hour ago is answered "pass them to Care".
3. **The times are the client's own offer,** at the place the visit goes to: their address, else the pincode they say, else the one on record. They are
   offered the next two, in different parts of a day, or up to eight of a day they ask for, looking two weeks on.
4. **There is one answer for each thing the assistant can do next,** and always in under two seconds: `not_yet` where ours comes too late, and
   `call_care` where something fails, the kind of call may not book a demo, or a demo is not what they need.
5. **Nothing is held and nothing is written.** A time offered may be gone by the time they say yes.
6. **The provider proves itself as it does for the question before a call,** by one check both routes share, with a limit of 300 an hour of its own.

## Alternatives

- **The provider's own ID of the call:** it is not promised with what an assistant asks during one.
- **To hold a time as it is offered:** a call that offers two and books none would keep both from everybody else.
- **To have the waitlist joined on the call:** the owner has nobody added to it by voice. The page on our site is named instead.

## Consequences

- No agent has a tool to ask with yet, so nothing is offered on a call by this alone. The booking comes next, then moving a visit, then the tools.
- That the provider hands our reference back is what its documents say. A real call on staging is to show it before any agent has the tool.
- Production's database is a long way from the Worker: how often the answer is `not_yet` is to be measured on staging before any agent has the tool.
- Tests: `test/worker/calls/free-times-on-a-call.test.ts`, `test/worker/calls/who-is-calling.test.ts`.
