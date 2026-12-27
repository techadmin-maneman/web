// The tables group's rows being chosen (./lists.tsx).

import {
  ChooseBox,
  ChooseHead,
  ChooseLine,
  ChooseRow,
  ChosenButton,
  ChosenPlace,
  ChosenSaid,
  type Choosing,
} from "../ChosenActions.tsx";
import { Messages } from "../Messages.tsx";
import { SelectionBar } from "../SelectionBar.tsx";
import { ChooseAll, Table } from "../Table.tsx";
import { LISTS } from "./page-words.ts";
import { nothing, opening, shown, type Sample } from "./sample.tsx";
import { choosingTable, DELETE_ACTION, PAYMENTS, WithChoosing, type Payment } from "./tables.tsx";
import { STATES } from "./words.ts";

const first = PAYMENTS[0];

/** A table's head and first row, each with its box, the row's ticked. */
export const oneToChoose = (rows: Choosing<Payment>) => (
  <Table>
    <thead>
      <tr>
        <ChooseHead choosing={rows} />
        <th scope="col">{LISTS.client}</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <ChooseRow choosing={rows} row={first} name={first.client} />
        <th scope="row">{first.client}</th>
      </tr>
    </tbody>
  </Table>
);

export const choosing: readonly Sample[] = [
  ...shown("ChooseAll", [
    [STATES.rest, () => <ChooseAll label={LISTS.payments} />],
    ["Some of them", () => <ChooseAll some label={LISTS.payments} />],
    [STATES.chosen, () => <ChooseAll defaultChecked label={LISTS.payments} />],
  ]),
  ...shown("ChooseHead", [[STATES.rest, () => <WithChoosing>{oneToChoose}</WithChoosing>]]),
  ...shown("ChooseBox", [
    [
      STATES.rest,
      () => (
        <WithChoosing>{(choosing) => <ChooseBox choosing={choosing} row={first} name={first.client} />}</WithChoosing>
      ),
    ],
  ]),
  ...shown("ChooseRow", [[STATES.rest, () => <WithChoosing>{oneToChoose}</WithChoosing>]]),
  ...shown("ChooseLine", [
    [
      STATES.rest,
      () => (
        <WithChoosing>
          {(choosing) => (
            <ChooseLine choosing={choosing} row={first} name={first.client}>
              {first.client}
            </ChooseLine>
          )}
        </WithChoosing>
      ),
    ],
  ]),
  ...shown("ChosenButton", [
    [STATES.rest, () => <ChosenButton action={DELETE_ACTION} rows={PAYMENTS} busy={null} onSend={nothing} />],
    [
      STATES.busy,
      () => <ChosenButton action={DELETE_ACTION} rows={PAYMENTS} busy={DELETE_ACTION.open} onSend={nothing} />,
    ],
  ]),
  ...shown("ChosenPlace", [
    [
      STATES.rest,
      () => (
        <ChosenPlace count={2}>
          <SelectionBar inPanel count={2} onClear={nothing}>
            <ChosenButton action={DELETE_ACTION} rows={PAYMENTS.slice(0, 2)} busy={null} onSend={nothing} />
          </SelectionBar>
        </ChosenPlace>
      ),
    ],
  ]),
  opening("ChosenSaid", STATES.wrong, "not-deleted", () => (
    <>
      <ChosenSaid
        count={0}
        said={{ words: `${LISTS.delete.notDone(1)}. ${LISTS.delete.refused}`, refused: true, nth: 1 }}
      />
      <Messages />
    </>
  )),
  ...shown("ChosenActions", [[STATES.rest, () => <WithChoosing>{choosingTable}</WithChoosing>]]),
];
