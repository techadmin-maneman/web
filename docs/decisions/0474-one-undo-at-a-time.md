# 0474. One Undo at a time

- Status: accepted
- Date: 2026-12-28
- Topic: Platform

## Context

A message may carry Undo ([0464](0464-one-message-one-question.md)). Where what it puts back is part of a record that is sent whole,
as a city, a list or a rule is, any other act that sends that record as the page showed it before would write over the Undo, or the
Undo over it. Asking each form and list to wait for one was tried and always missed some: a list's moves, a switch that counts
first, a rule's Reset.

## Decision

1. **An Undo is offered until anything else is begun.** It goes at the press, before what was pressed hears it, and as a question
   or a drawer opens, so it never lies over one. A press on a link, on what only closes, on the message itself, and words typed
   begin nothing.
2. **While an Undo is on its way nothing else begins.** A press does nothing, and a button, an icon's button, a menu's button and a
   switch say that they wait. What only closes, a question's No and a link still answer. **Nor does the SOS wait:** the way to
   it, the hold and "I’m safe" answer, and what they send goes ahead of the Undo (`ahead`, `packages/web-kit/api.ts`).
3. **After it, kept, refused or lost, what is on screen is read again once** before anything can be pressed, for ten seconds at
   most (`readNow`, `packages/ui/useLoad.ts`). What had no answer stays as it stands, with "Couldn’t load this.", or the app’s
   own words, and Try again. Where what is put back is kept in this browser alone (`here`, `packages/ui/say.ts`), nothing is read.
4. **Two places hold this and nothing else is asked to.** The window hears every press (`packages/ui/one-undo.ts`, given to
   `Messages` by an app that offers an Undo). The app's client sends any other write only once the Undo's own is answered
   (`packages/web-kit/putting-back.ts`): a choice in a select, or a write no press began, cannot be refused without its box and
   the page falling apart.
5. **An Undo's write goes under a new key.** A write whose answer was lost keeps its key, and an Undo back to that value would be
   answered from before with nothing written. Only what it sends as it is pressed is its own, so it sends before it waits for
   anything; another lost write sent again meanwhile keeps its key, and is done once. An Undo's own key is not kept where its
   answer is lost, or a later save of that value would be answered from it.

## Alternatives

- **Each sender waits for itself:** three reviews running each found senders that did not.
- **The console held until every read is answered:** one read that fails for good would stop every button.
- **A version sent with Undo:** no Save sends one, and a refused Undo would be the common case.
- **The technician's outbox taking an Undo down as it sends, as a write of the console's does:** it sends by itself, so an Undo
  would go with nobody having pressed anything. What it sends waits its turn instead.

## Consequences

- What acts with no press is named, with what it does, in `test/node/architecture/one-undo.test.ts`, which also fails for a second
  client, a write beside it and a read that is not asked again.
- Where the read after an Undo fails, the page shows the value from before it, and the next save of that record sends that, as
  after a save whose answer is lost.
- Each tab has its own Undo, and an Undo can write over a colleague's change of the same moments, as a save can.
- Only an app that offers an Undo loads what runs one, with its messages: the console (`apps/ops/src/frame/Said.tsx`), the
  technician app (`apps/tech/src/frame/Said.tsx`) and the client app (`apps/app/src/App.tsx`). What buttons and questions need is
  apart, in each app's first script (`packages/ui/undo-out.ts`). The words of the console's icons now load beside its first page, which keeps
  the first load within its 175 KB ([0295](0295-the-consoles-first-load.md)).
- Tests: `test/dom/ui-one-undo.test.ts`, `test/dom/ui-undo.test.ts`, `test/dom/ui-undo-random.test.ts`,
  `test/node/front-ends/web-kit-api.test.ts`.
