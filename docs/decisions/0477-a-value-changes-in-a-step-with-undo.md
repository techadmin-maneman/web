# 0477. A value changes in a step, with Undo

- Status: accepted
- Date: 2026-12-28
- Topic: The ops console
- Amends [0314](0314-change-everywhere-and-forms-in-a-grid.md): where Change opens, and what `SettingPairs` and `ReadRow`
  stand in for

## Context

[0314](0314-change-everywhere-and-forms-in-a-grid.md) opened Change two ways: a dialog on a page, and boxes in the row inside a
drawer, with Save and Cancel in opposite orders. What was saved was said beside its row, and nothing could be put back.

## Decision

1. **Change opens a step** (`packages/ui/EditableRow.tsx`, `packages/ui/DrawerStep.tsx`): in the drawer the row stands in, or a
   drawer over its page. It holds the value's box, what the value is now, and Cancel and Save.
2. **`ValueRow` is the row one box holds** (`packages/ui/ValueRow.tsx`): words, lines, a figure, money or a choice.
3. **What is saved is said once, with Undo,** which sends what the box opened with through the same save. A row whose old value
   cannot truly come back says so with `undo={false}`, or says how else it is put back.
4. **Undo is offered only where nothing else was under way** as Save was pressed, or has begun since (`nothingElse`,
   `packages/ui/one-undo.ts`): an act still reading could send what it read over the Undo. Else "Saved" stands alone. What
   holds the rest of the app meanwhile is [0474](0474-one-undo-at-a-time.md).
5. **A record sent whole shows the API's answer before it is read again.** Else, where that read fails, its next change sends
   the old value back. A city renamed takes its own rules and prices to its new name in the same change.
6. **An Undo can be pressed for eight seconds, for a minute at most while its message is pointed at, and goes as the page is hidden** (`sayKept`, `packages/ui/one-undo.ts`):
   later it could go over a colleague's change. A computer asleep runs no clock, so the press reads the
   time again, and past the minute sends nothing and says so.
7. **What holds from a day is put back by what the API says the save wrote over,** never by what the page had read. A price to
   come is withdrawn, or the one it wrote over set again, and only while that day still holds it: another figure, set by a
   colleague since, stands, and why is said. A rate or a grade is set back from the same day. There is no Undo where no route takes it back (a first price from
   today, a rate from a later day that had none), nor for a figure that wrote over itself, sent before with its answer lost.
8. **A row whose value comes only by the read after its save says so** (`rereads`): where that read has failed, its next Save
   sends what is in the box though nothing was typed, and offers no Undo to a value older than the one kept.
9. **A Save goes under a new key** (`fresh`, `packages/web-kit/putting-back.ts`) but for the same draft sent again in the same step
   after a refusal: an earlier save of that value whose answer was lost would else answer for it, with nothing written.
10. **Enter counts at once from a person who has typed in the step** (`packages/ui/useRead.ts`), within the half second in which a sheet takes no
    other press ([0469](0469-a-second-tap-is-the-firsts.md), 5): nobody types in what they have not read.

## Alternatives

- **Undo on every row:** a client's city, a repair or a lead marked lost starts other things that do not come back with the value.
- **A version sent with Undo:** no Save sends one, but for a hair profile's, which refuses an Undo over a later one.

## Consequences

- An Undo can write over a colleague's change of the same minute, as a Save can, but for a price.
- A flow's rows have no Undo: a draft is put back by "Discard changes".
- Where a technician's day starts has none: the old address is kept by its words alone, with no place to send.
- For the minute of a release a new console on the old API says "Saved" with no Undo for what holds from a day.
- Tests: `test/dom/ui-editable-row.test.ts`, `test/dom/ui-undo.test.ts`, `test/dom/ops-undo.test.ts`,
  `test/node/architecture/edit-step.test.ts`, `test/node/front-ends/web-kit-api.test.ts`.
