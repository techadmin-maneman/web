# 0463. One of each box, tick, dot, switch and count

- Status: accepted
- Date: 2026-12-25
- Topic: Platform

## Context

A person met several of everything they type in, tick or choose. An error stood under a hint that stayed. A figure had no
sign, unit or commas in its box. There were two ticks, three dots, two counts and three ways to choose a file, and a
pasted "123 456" lost its last digit in a code's boxes.

## Decision

1. **`Field` says one thing beneath its box**: the hint, or what is wrong in its place, read aloud as it comes. A screen
   names what it asks and never writes a label, a hint or an error beside a box by hand. A form that says one line for
   several boxes itself (`SaidByForm`) has each show it and none say it, so it is heard once.
2. **Every box has the same states**, once, in `packages/ui/field.module.css`: at rest, pointed at, typed in, wrong, read
   and not changed, not usable. One typed in is edged in navy, on the site too, whose ring is brass on every other
   control (ADR 0266): gold is never a state. On the hero's navy, where a navy edge would be lost, it is brass.
3. **What is drawn in a figure's box is never what is sent.** Its sign, its unit and India's commas lie over the figure
   as it was typed; the box holds and sends "2200". The box stays the browser's own, so its limits and its form work.
4. **`Select` stays the browser's own list**, and over ten choices a mouse or the keyboard at a desk opens a `PickList`
   that sets it. A finger gets the browser's own list however long it is, and so does anyone where the list's code cannot
   be had: the page is never loaded again for it. What is pressed is chosen by its value, never by its place, since the
   choices may be read again while the list is open.
5. **A tick, a dot and a switch answer a press on their words.** The sign-off's checks are tick boxes, not pressed
   buttons. A switch that is being sent stands where it was put and goes back if it is refused.
6. **`FilePick` is the one upload box.** The file stands in it by its name and size, with Remove, and stays when the
   picker is closed with nothing chosen: what a form would send is always in view. From the moment another file is given,
   the form has nothing to send until that one is read (`useFileText`), and one that cannot be read is said beneath it.
   The box takes no other file while its rows are being added or saved. A file replaced, removed or cancelled takes
   with it what its changes were asked or refused, so nothing is sent from a file the box no longer names; one saved or
   cancelled leaves the box empty.
7. **A label read by the camera is shown before it is taken**: named under a tick for 600 ms. The camera's own Stop takes
   it at once, since the person has seen it read; anything else that closes the camera in that moment, as "No label on
   it" does, leaves it untaken. A refused camera can be asked again. Its picture is as wide
   as the box a label is typed in, so at a desk the box, what is said and Try again are in view together.
8. **Suggestions belong to the box in use.** Leaving it closes them, an answer still to come included; coming back shows
   them again, or asks again what was not answered.
9. **A code sent by itself is one that was typed.** Each is one of a few tries. A digit typed into a full code is refused
   wherever the caret is, and a whole code pasted takes the place of the one there. One refused is marked whole, so that
   typing begins the next; put right in part, it waits for the button.

## Consequences

- A figure's box is an input inside a `span`, so a screen's style that sizes it names the box, not its input.
- A test finds the sign-off's checks as tick boxes, and a chosen file by the name in its box.
- `Label`, `WordsField`, `CheckRow`, `SelectCard` and `FieldRows` are gone. `FileInput` has no look and is only for a page
  that opens the chooser from a button of its own.
- Dates, times and the choice cards keep their own parts for now, as do the technician's own counts.
- Tests: `test/dom/ui-fields.test.ts`, `test/dom/ui-code-field.test.ts`, `test/dom/ui-file-pick.test.ts`,
  `test/dom/ui-qr-camera.test.ts`, `test/dom/ui-redesign-parts.test.ts`, `test/dom/ui-long-list-load.test.ts`,
  `test/dom/building-search.test.ts`; and the library's judge, that a mark stands in its box (`e2e/kit/judge.ts`).
