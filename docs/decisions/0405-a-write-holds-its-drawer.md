# 0405. A write is sent once, and its drawer waits for the answer

- Status: accepted
- Date: 2026-12-13
- Topic: The ops console
- Follows [0058](0058-one-tap-per-intent.md), which guards a tap where its button is

## Context

A drawer in the console could be closed, by its cross, Escape or Cancel, while a write in it was on its way. Whoever
closed it never saw the answer, opened the drawer again and did the same thing twice: a second cancel, a second refund
asked for. ADR 0058's guard, `useOneAtATime`, held the button only, and each screen had to use it: credits, stock
recorded, requests to delete and others went from forms with a busy flag of their own.

## Decision

1. **The API client holds the drawer, not each form.** The client tells `packages/ui/hold-open.ts` of every write as it
   goes and once it is answered, refused or lost. Until then each open drawer has no cross, keeps Escape to itself, and
   its Cancel and Back wait.
2. **The last write, asked for again while it is out, is not sent.** The second press shares the first's answer. A
   different write in between lets the next one go, so a switch pressed on, off and on again ends on. It holds only for
   a client that keys its writes, which is the console's. A write whose answer was lost keeps its key until it is
   answered, whatever goes between, as before: a transfer sent again after another is not made twice. A switch may so
   need one press more after a lost answer. Staff and Roles show how it then stands: a write's answer is drawn
   there only until the page is read again (`useLoad`'s third), so one kept from before never outlasts that read.
3. **A call that changes nothing a screen shows holds nothing**, and no page is read again for it: one that asks what a
   write would do, sent with `confirm: false` (a cancel's terms, whom a cohort's message would reach, a launch), and
   one that says so itself with `looks` (a search by what is typed, a device's alerts given again as the console
   opens).
4. **A read is not shared past a write.** One asked for after a write is answered is sent, though the same read from
   before it is still out.
5. **The focus comes back.** A box held as its form sends loses the focus; it has it again once it may be used, or the
   dialog has it where the box is gone.

## Consequences

- `useOneAtATime` still guards a button, and holds its drawer through work of several steps.
- A browser's own Back on a phone can still close a dialog, which opens again while its write is out.
- Tests: `test/dom/ui-held-drawer.test.ts`, `test/node/front-ends/web-kit-api.test.ts`,
  `e2e/ops/book-visit-sending.e2e.ts`, `e2e/ops/clients-money.e2e.ts`.
