// The library page's lists and tables (./LibraryPage.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "../Badge.tsx";
import { BulletList } from "../BulletList.tsx";
import { Button, RowButton } from "../Button.tsx";
import { DecisionQueue } from "../DecisionQueue.tsx";
import { ExpandListRow } from "../ExpandRows.tsx";
import { Initials } from "../Initials.tsx";
import { ListRow, ListRows, ViewRows } from "../ListRow.tsx";
import { ListTools } from "../ListTools.tsx";
import { NoValue } from "../NoValue.tsx";
import { NumberedSteps } from "../NumberedSteps.tsx";
import { Pager, usePages } from "../Pager.tsx";
import { RowGroupTitle } from "../RowGroupTitle.tsx";
import { RowHead } from "../RowHead.tsx";
import { SelectionBar } from "../SelectionBar.tsx";
import { CellDetail, columnWidth, RowActions, rowRule, RowOpener, SortButton, Table, TableScroll } from "../Table.tsx";
import { ListTotal, Narrowing, PeriodRange, SortOnce, TableEnd } from "../TableTools.tsx";
import { WholeWords } from "../WholeWords.tsx";
import { choosing } from "./choosing.tsx";
import { LISTS } from "./page-words.ts";
import styles from "./library-page.module.css";
import { Kept, nothing, onCards, shown, touched, type Sample } from "./sample.tsx";
import {
  GIVING_WAY,
  MANY_PAYMENTS,
  choosingTable,
  OrdersTable,
  PAYMENTS,
  paymentsTable,
  WithChoosing,
  WithView,
} from "./tables.tsx";
import { ACTS, LONG_LINE, LONG_NAME, PEOPLE, SAID, STATES } from "./words.ts";

/** One row of a list, as a list draws it. */
const row = (props: Partial<Parameters<typeof ListRow>[0]>) => (
  <ListRows label={LISTS.visits}>
    <ListRow title={LISTS.first.title} meta={LISTS.first.meta} end={LISTS.first.end} {...props} />
  </ListRows>
);

/** A row of a table, with its head and cell. */
const oneRow = (head: React.ReactNode, cell: React.ReactNode, className?: string) => (
  <Table>
    <tbody>
      <tr className={className}>
        <th scope="row">{head}</th>
        <td>{cell}</td>
      </tr>
    </tbody>
  </Table>
);

/** A row of a table whose head is the part itself. */
const headed = (head: React.ReactNode) => (
  <Table>
    <tbody>
      <tr>
        {head}
        <td>{LISTS.first.end}</td>
      </tr>
    </tbody>
  </Table>
);

function Paged() {
  const pages = usePages(PAYMENTS, 1);
  return <Pager pages={pages} words={LISTS.pages} />;
}

/** What a panel holds: a table and its rows, and the bars about it. */
const IN_PANELS = [
  "Table",
  "TableScroll",
  "ExpandRows",
  "ExpandedRow",
  "RowOpener",
  "RowHead",
  "RowActions",
  "CellDetail",
  "SortButton",
  "SortHeads",
  "SortOnce",
  "Narrowing",
  "TableTotal",
  "ListTotal",
  "TableEnd",
  "ListTools",
  "ChooseHead",
  "ChooseRow",
  "ChosenActions",
  "RowGroupTitle",
];

export const lists: readonly Sample[] = onCards(IN_PANELS, [
  ...shown("ListRow", [
    ...touched(() => row({ onClick: nothing, chevron: true })),
    ["Every part of it", () => row({ lead: LISTS.first.lead, icon: ACTION_ICONS.calendar, onClick: nothing })],
    ["With a mark", () => row({ mark: <Initials name={PEOPLE.rohan} />, onClick: nothing })],
    ["Late", () => row({ ...LISTS.second, endTone: "error", rule: "error", onClick: nothing })],
    ["With its own action", () => row({ onClick: nothing, action: <RowButton>{ACTS.assign}</RowButton> })],
    [STATES.chosen, () => row({ current: true, onClick: nothing })],
    [STATES.off, () => row({ disabled: true, onClick: nothing })],
    [STATES.viewOnly, () => row({})],
    [STATES.long, () => row({ title: LONG_NAME, onClick: nothing })],
    [STATES.lines, () => row({ title: LONG_LINE, wrap: true, onClick: nothing })],
  ]),
  ...shown("ListRows", [
    [
      STATES.rest,
      () => (
        <ListRows label={LISTS.visits}>
          {[LISTS.first, LISTS.second, LISTS.third].map((each) => (
            <ListRow key={each.title} title={each.title} meta={each.meta} end={each.end} onClick={nothing} />
          ))}
        </ListRows>
      ),
    ],
  ]),
  ...shown("ViewRows", [
    [
      STATES.rest,
      () => (
        <ViewRows
          label={LISTS.payments}
          rows={PAYMENTS}
          row={(each) => ({ key: each.id, title: each.client, meta: each.visit, onClick: nothing })}
        />
      ),
    ],
  ]),
  ...shown("ExpandListRow", [
    ...([false, true] as const).map(
      (open) =>
        [
          open ? STATES.open : STATES.folded,
          () => (
            <ListRows label={LISTS.payments}>
              <ExpandListRow
                open={open}
                onToggle={nothing}
                title={LISTS.orders[0].name}
                meta={LISTS.orders[0].meta}
                label={LISTS.orders[0].name}
              >
                {LISTS.pieces.map((piece) => (
                  <ListRow key={piece.name} title={piece.name} end={piece.count} />
                ))}
              </ExpandListRow>
            </ListRows>
          ),
        ] as const,
    ),
  ]),
  ...shown("Table", [
    [STATES.rest, () => <WithView>{paymentsTable}</WithView>],
    [
      "Plain",
      () => (
        <Table plain>
          <tbody>
            <tr className={rowRule("error")}>
              <th scope="row">{PEOPLE.karan}</th>
              <td>
                <NoValue />
              </td>
            </tr>
          </tbody>
        </Table>
      ),
    ],
    [STATES.chosen, () => <WithChoosing>{choosingTable}</WithChoosing>],
    [STATES.long, () => oneRow(LONG_NAME, LONG_LINE)],
  ]),
  ...shown("TableScroll", [
    [
      STATES.rest,
      () => (
        <>
          <p id="library-scroll">{LISTS.payments}</p>
          <TableScroll labelledBy="library-scroll">{oneRow(PEOPLE.rohan, LISTS.first.end)}</TableScroll>
        </>
      ),
    ],
  ]),
  ...shown("ExpandRows", [["One open, one folded", () => <OrdersTable />]]),
  ...shown("ExpandedRow", [[STATES.open, () => <OrdersTable />]]),
  ...shown(
    "RowOpener",
    touched(() =>
      oneRow(
        <RowOpener onOpen={nothing} meta={PEOPLE.area}>
          {PEOPLE.rohan}
        </RowOpener>,
        LISTS.first.end,
      ),
    ),
  ),
  ...shown("RowHead", [
    [
      STATES.rest,
      () =>
        headed(
          <RowHead mark={<Initials small name={PEOPLE.rohan} />} meta={PEOPLE.area}>
            {PEOPLE.rohan}
          </RowHead>,
        ),
    ],
    [STATES.long, () => headed(<RowHead wraps>{LONG_NAME}</RowHead>)],
  ]),
  ...shown("RowActions", [
    [
      STATES.rest,
      () =>
        oneRow(
          PEOPLE.rohan,
          <RowActions>
            <RowButton>{ACTS.change}</RowButton>
            <RowButton>{ACTS.assign}</RowButton>
          </RowActions>,
        ),
    ],
  ]),
  ...shown("CellDetail", [
    [STATES.rest, () => oneRow(PEOPLE.rohan, <CellDetail name={LISTS.city}>{PEOPLE.area}</CellDetail>)],
  ]),
  ...shown("NoValue", [[STATES.empty, () => <NoValue />]]),
  ...shown(
    "SortButton",
    (["ascending", "descending"] as const).map((direction) => [
      direction === "ascending" ? "Smallest first" : "Largest first",
      () => (
        <Table>
          <thead>
            <tr>
              <th scope="col" aria-sort={direction} className={columnWidth("amount")}>
                <SortButton direction={direction} onSort={nothing}>
                  {LISTS.amount}
                </SortButton>
              </th>
            </tr>
          </thead>
        </Table>
      ),
    ]),
  ),
  ...shown("SortHeads", [[STATES.rest, () => <WithView>{paymentsTable}</WithView>]]),
  ...shown("SortOnce", [
    [
      "Once a head gives way",
      () => (
        <div className={styles.narrowTable}>
          <WithView columns={GIVING_WAY}>{(view) => <SortOnce view={view} />}</WithView>
        </div>
      ),
    ],
  ]),
  ...shown("Narrowing", [
    [
      STATES.rest,
      () => (
        <WithView>
          {(view) => <Narrowing view={view} sorting={view} label={LISTS.payments} search={LISTS.find} />}
        </WithView>
      ),
    ],
  ]),
  ...shown("PeriodRange", [
    [
      STATES.rest,
      () => (
        <Kept start={{ from: "2026-12-01", to: "2026-12-23" }}>
          {(period, keep) => <PeriodRange period={period} onPeriod={keep} label={LISTS.paidOn} />}
        </Kept>
      ),
    ],
  ]),
  ...shown("TableTotal", [[STATES.rest, () => <WithView>{paymentsTable}</WithView>]]),
  ...shown("ListTotal", [[STATES.rest, () => <WithView>{(view) => <ListTotal view={view} />}</WithView>]]),
  ...shown("TableEnd", [
    ["More to show", () => <WithView page={1}>{(view) => <TableEnd view={view} />}</WithView>],
    [STATES.empty, () => <WithView rows={[]}>{(view) => <TableEnd view={view} empty={LISTS.nothing} />}</WithView>],
  ]),
  ...shown("ListTools", [
    [
      STATES.rest,
      () => (
        <ListTools rows={MANY_PAYMENTS} textOf={(each) => each.client} label={LISTS.find}>
          {(found) => (
            <ViewRows
              label={LISTS.payments}
              rows={found.slice(0, 2)}
              row={(each) => ({ key: each.id, title: each.client })}
            />
          )}
        </ListTools>
      ),
    ],
  ]),
  ...shown("Pager", [[STATES.rest, () => <Paged />]]),
  ...choosing,
  ...shown("SelectionBar", [
    [
      STATES.chosen,
      () => (
        <SelectionBar count={2} onClear={nothing}>
          <Button variant="secondary" size="small">
            {ACTS.send}
          </Button>
        </SelectionBar>
      ),
    ],
  ]),
  ...shown("DecisionQueue", [
    [
      "Three to decide",
      () => (
        <DecisionQueue
          titleId="library-decisions"
          title={LISTS.decisions}
          items={PAYMENTS}
          rowKind={LISTS.kind}
          empty={LISTS.decided}
        >
          {(item) => (
            <section>
              <p>{item.client}</p>
              <RowButton>{LISTS.charge}</RowButton>
            </section>
          )}
        </DecisionQueue>
      ),
    ],
    [
      STATES.empty,
      () => (
        <DecisionQueue
          titleId="library-decided"
          title={LISTS.decisions}
          items={[]}
          rowKind={LISTS.kind}
          empty={LISTS.decided}
        >
          {() => <Badge>{SAID.answered}</Badge>}
        </DecisionQueue>
      ),
    ],
  ]),
  ...shown("RowGroupTitle", [[STATES.rest, () => <RowGroupTitle>{LISTS.visits}</RowGroupTitle>]]),
  ...shown("NumberedSteps", [
    [STATES.rest, () => <NumberedSteps steps={LISTS.steps} />],
    [STATES.lines, () => <NumberedSteps steps={[LONG_LINE]} />],
  ]),
  ...shown("BulletList", [
    [STATES.rest, () => <BulletList points={LISTS.points} />],
    [STATES.lines, () => <BulletList points={[LONG_LINE]} />],
  ]),
  ...shown("WholeWords", [[STATES.lines, () => <WholeWords text={LONG_LINE} />]]),
]);
