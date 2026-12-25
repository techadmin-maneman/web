// The lists group's rows being chosen (./lists.tsx).

import {
  ChooseBox,
  ChooseHead,
  ChooseLine,
  ChooseRow,
  ChosenButton,
  ChosenPlace,
  ChosenSaid,
} from "../ChosenActions.tsx";
import { ChooseAll, Table } from "../Table.tsx";
import { LISTS } from "./page-words.ts";
import { nothing, opening, shown, type Sample } from "./sample.tsx";
import { choosingTable, DELETE_ACTION, PAYMENTS, WithChoosing } from "./tables.tsx";
import { STATES } from "./words.ts";

const first = PAYMENTS[0];

export const choosing: readonly Sample[] = [
  ...shown("ChooseAll", [
    [STATES.rest, () => <ChooseAll label={LISTS.payments} />],
    ["Some of them", () => <ChooseAll some label={LISTS.payments} />],
    [STATES.chosen, () => <ChooseAll defaultChecked label={LISTS.payments} />],
  ]),
  ...shown("ChooseHead", [
    [
      STATES.rest,
      () => (
        <WithChoosing>
          {(choosing) => (
            <Table>
              <thead>
                <tr>
                  <ChooseHead choosing={choosing} />
                  <th scope="col">{LISTS.client}</th>
                </tr>
              </thead>
            </Table>
          )}
        </WithChoosing>
      ),
    ],
  ]),
  ...shown("ChooseBox", [
    [
      STATES.rest,
      () => (
        <WithChoosing>{(choosing) => <ChooseBox choosing={choosing} row={first} name={first.client} />}</WithChoosing>
      ),
    ],
  ]),
  ...shown("ChooseRow", [
    [
      STATES.rest,
      () => (
        <WithChoosing>
          {(choosing) => (
            <Table>
              <tbody>
                <tr>
                  <ChooseRow choosing={choosing} row={first} name={first.client} />
                  <th scope="row">{first.client}</th>
                </tr>
              </tbody>
            </Table>
          )}
        </WithChoosing>
      ),
    ],
  ]),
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
  ...shown("ChosenPlace", [[STATES.rest, () => <ChosenPlace count={2}>{LISTS.delete.ask(2)}</ChosenPlace>]]),
  opening("ChosenSaid", STATES.wrong, "not-deleted", () => (
    <ChosenSaid count={0} said={{ words: LISTS.delete.notDone(1), refused: true, nth: 1 }} />
  )),
  ...shown("ChosenActions", [[STATES.rest, () => <WithChoosing>{choosingTable}</WithChoosing>]]),
];
