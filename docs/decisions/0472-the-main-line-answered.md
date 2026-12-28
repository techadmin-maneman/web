# 0472. The assistant answers a number ops set, and passes a caller to Care

- Status: accepted
- Date: 2026-12-28
- Topic: Messages and the CRM
- Amends [0457](0457-an-agent-for-each-kind-of-call.md): the agent of "Calls to us" is given a number, where to ask what it is told of a call, and a way to pass one on.

## Context

[0470](0470-calls-to-us.md) and [0471](0471-what-a-call-to-us-comes-to.md) keep a call to us and settle it. Nothing yet had the assistant
answer a number, told it anything as a call came in, or let it pass a caller to Care.

## Decision

1. **The provider asks us before its agent speaks** (`GET /api/hooks/calls/caller`) and waits three seconds, so we answer within two
   with whatever is ready by then. An answer has every name the agent's words use, whatever went wrong on our side.
2. **It proves itself by our token and its published addresses.** Every refusal is the same. The same token from another address opens
   an alert, which only a person closes.
3. **The call is written down as it is asked about.** What came of it is still only read from the provider's record.
4. **Four rules are settings:** Care's number, the assistant's number, and what is said while Care are away, in two languages. Both numbers
   are empty until ops fill them, and neither may be one of ours.
5. **A caller is passed on only in Care's hours,** and only by an agent that was sent the number now set: `call_agents.rules_sent` has the rules it goes by.
   A call passed on that nobody took is "Asked for a person".
6. **A new number is linked before the one before it is let go,** so a refusal leaves the old one answered. A number that another agent answers is never taken.
   One the provider will not let go has an alert of its own, as it is answered still.

## Alternatives

- **Care's number on the call, not on the agent:** the provider's own tool to pass a call takes it from the agent alone.
- **To be told of each call by the provider's webhook:** it has no documented way to send the token ours asks for.

## Consequences

- Nothing is answered until ops set a number and calls are on. The rules are set over the console's API, as no page has them yet. The runbook has
  the steps, and the order to stop in.
- A call passed on does not come back to the assistant.
- Tests: `test/worker/calls/who-is-calling.test.ts`, `test/worker/calls/our-line.test.ts`, `test/worker/calls/call-rules.test.ts`,
  `test/worker/calls/call-rules-routes.test.ts`, `test/node/policy/words-to-us.test.ts`.
