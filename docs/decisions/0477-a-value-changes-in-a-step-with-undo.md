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
4. **Undo is offered only until the next write,** so it never sends a record over a later change of the same person's. Until it has
   ended, its page read again, Save and Add wait for it (`FormSend`), and so does any other act that sends a record whole (`useUndoOut`), so none goes over it.
5. **An Undo goes under a new key** (`anew` in `packages/web-kit/api.ts`): a write whose answer was lost keeps its key, and an Undo
   back to that value would be answered from before with nothing written. Only what it sends as it is pressed is its own, so a
   row sends before it waits for anything; any other lost write sent again meanwhile keeps its key, and is done once.
6. **Enter counts at once from a person who has typed in the step** (`packages/ui/useRead.ts`), within the half second in which a sheet takes no
   other press ([0469](0469-a-second-tap-is-the-firsts.md), 5): nobody types in what they have not read.

## Alternatives

- **Undo on every row:** a client's city, a repair or a lead marked lost starts other things that do not come back with the value.
- **A version sent with Undo:** no Save sends one, but for a hair profile's, which refuses an Undo over a later one.

## Consequences

- An Undo can write over a colleague's change of the same moments, as a Save can.
- A flow's rows have no Undo: a draft is put back by "Discard changes".
- A price, an add-on's own visit, a technician's rate and a technician's grade have none: each holds from a day, so the same save
  with the old figure would not always put back what stood before.
- Tests: `test/dom/ui-editable-row.test.ts`, `test/dom/ui-undo.test.ts`, `test/dom/ops-undo.test.ts`,
  `test/node/architecture/edit-step.test.ts`, `test/node/front-ends/web-kit-api.test.ts`.
