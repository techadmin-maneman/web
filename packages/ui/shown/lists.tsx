// The library page's lists and tables (./LibraryPage.tsx).

import { useState, type ReactNode } from "react";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "../Badge.tsx";
import { Button, RowButton } from "../Button.tsx";
import { classes } from "../classes.ts";
import { DecisionQueue } from "../DecisionQueue.tsx";
import { ExpandListRow } from "../ExpandRows.tsx";
import { Initials } from "../Initials.tsx";
import { ListRow, ListRows, ViewRows } from "../ListRow.tsx";
import { NoValue } from "../NoValue.tsx";
import { NumberedSteps, StepTile } from "../NumberedSteps.tsx";
import { Photo } from "../Photo.tsx";
import { SelectionBar } from "../SelectionBar.tsx";
import { ACTIONS, CellDetail, RowActions, RowHead, rowRule, RowOpener, Table, TableScroll } from "../Table.tsx";
import { ListTotal, Narrowing, PeriodRange, SortOnce, TableEnd } from "../TableTools.tsx";
import { PanelLoading } from "../States.tsx";
import { WholeWords } from "../WholeWords.tsx";
import { choosing, oneToChoose } from "./choosing.tsx";
import { faceWithHair } from "./faces.tsx";
import { LISTS } from "./page-words.ts";
import styles from "./library-page.module.css";
import { sections } from "./sections.tsx";
import { Kept, named, nothing, onCards, over, pressed, reached, shown, touched, type Sample } from "./sample.tsx";
import {
  GIVING_WAY,
  headed,
  oneRow,
  OrdersTable,
  PAYMENTS,
  paymentsTable,
  sorted,
  WithChoosing,
  WithView,
  type Payment,
} from "./tables.tsx";
import type { TableView } from "../useTableView.ts";
import { ACTS, FIELDS, LONG_LINE, LONG_NAME, PEOPLE, SAID, STATES } from "./words.ts";

/** One row of a list, as a list draws it. */
const row = (props: Partial<Parameters<typeof ListRow>[0]>) => (
  <ListRows label={LISTS.visits}>
    <ListRow title={LISTS.first.title} meta={LISTS.first.meta} end={LISTS.first.end} endTone="plain" {...props} />
  </ListRows>
);

/** Steps with titles, each with a picture: its colours are the page's own, so it is drawn once a sample. */
function Titled() {
  const [src] = useState(faceWithHair);
  const photo = <Photo src={src} alt={LISTS.stand} shape="4/3" corner="small" />;
  const picture = <div className={styles.photo}>{photo}</div>;
  return <NumberedSteps items={LISTS.titled.map((each) => ({ ...each, picture }))} />;
}

/** One step of a few side by side, in the list its page draws, as wide as a phone gives it. */
function Tile({ number }: { number?: string }) {
  const [src] = useState(faceWithHair);
  const [step] = LISTS.titled;
  return (
    <ol role="list" className={classes(styles.phone, styles.tiles)}>
      <StepTile {...step} {...(number === undefined ? {} : { number })} note={LISTS.tile.note}>
        {number !== undefined && <Photo src={src} alt={LISTS.stand} shape="4/3" />}
      </StepTile>
    </ol>
  );
}

/** A table in the box it scrolls in, named by the line above it. */
const scrolled = (name: string) => (
  <>
    <p id={name}>{LISTS.payments}</p>
    <TableScroll labelledBy={name}>{oneRow(PEOPLE.rohan, LISTS.first.end)}</TableScroll>
  </>
);

/** The same, its columns wider together than the box. */
const wider = (name: string, table: ReactNode = <WithView>{paymentsTable}</WithView>) => (
  <div className={styles.wideTable}>
    <p id={name}>{LISTS.payments}</p>
    <TableScroll labelledBy={name}>{table}</TableScroll>
  </div>
);

/** A table that is a drawing, no phone's cards: its box scrolls there too, as the Day view's hours do. */
const drawing = (
  <Table plain className={styles.plainTable}>
    <tbody>
      <tr>
        <th scope="row">
          <RowButton>{ACTS.change}</RowButton>
        </th>
        <td />
      </tr>
    </tbody>
  </Table>
);

/** A table's rows as a phone lists them. */
const viewRows = (rows: readonly Payment[]) => (
  <ViewRows
    label={LISTS.payments}
    rows={rows}
    row={(each) => ({ key: each.id, title: each.client, meta: each.visit, onClick: nothing })}
  />
);

/** What waits to be decided; `kind` begins each row's id. */
const deciding = (kind: string, items: readonly Payment[] = PAYMENTS) => (
  <DecisionQueue titleId={`library-${kind}`} title={LISTS.decisions} items={items} rowKind={kind} empty={LISTS.decided}>
    {(item, decided) => (
      <section>
        <p>{item.client}</p>
        <Button variant="primary" size="small" onClick={decided}>
          {LISTS.charge}
        </Button>
      </section>
    )}
  </DecisionQueue>
);

const sortOnce = () => (
  <div className={styles.narrowTable}>
    <WithView columns={GIVING_WAY}>{(view) => <SortOnce view={view} />}</WithView>
  </div>
);

const narrowing = (view: TableView<Payment>) => (
  <Narrowing view={view} sorting={view} label={LISTS.payments} search={LISTS.find} />
);

const tight = () => (
  <div className={styles.narrowTable}>
    <WithView columns={GIVING_WAY}>{narrowing}</WithView>
  </div>
);

/** What a panel holds: a table and its rows, and the bars about it. */
const IN_PANELS = [
  "NumberedSteps",
  "ViewRows",
  "NoValue",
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
  "ChooseHead",
  "ChooseRow",
  "ChosenActions",
  "ChosenPlace",
];

export const lists: readonly Sample[] = onCards(IN_PANELS, [
  ...sections,
  ...shown("ListRow", [
    ...touched(() => row({ onClick: nothing })),
    ["With its time", () => row({ lead: LISTS.first.lead, end: undefined, onClick: nothing })],
    [STATES.icon, () => row({ icon: ACTION_ICONS.calendar, onClick: nothing })],
    ["With a mark", () => row({ mark: <Initials small name={PEOPLE.rohan} />, onClick: nothing })],
    ["Late", () => row({ ...LISTS.second, endTone: "error", rule: "error", onClick: nothing })],
    ["With a day", () => row({ onClick: nothing, end: LISTS.third.meta, endTone: "muted" })],
    ["A page elsewhere", () => row({ href: "https://maneman.in", end: undefined })],
    ["A document, in a tab of its own", () => row({ leaves: true, onClick: nothing })],
    ["With its own action", () => row({ onClick: nothing, action: <RowButton>{ACTS.assign}</RowButton> })],
    [STATES.chosen, () => row({ current: true, onClick: nothing })],
    [STATES.off, () => row({ disabled: true, onClick: nothing })],
    [STATES.viewOnly, () => row({})],
    [STATES.waiting, () => row({ waiting: true })],
    [STATES.long, () => row({ title: LONG_NAME, onClick: nothing })],
    [STATES.lines, () => row({ title: LONG_LINE, wrap: true, onClick: nothing })],
  ]),
  ...shown("ListRows", [
    [
      STATES.rest,
      () => (
        <ListRows label={LISTS.visits}>
          {[LISTS.first, LISTS.second, LISTS.third].map((each) => (
            <ListRow
              key={each.title}
              title={each.title}
              meta={each.meta}
              end={each.end}
              endTone={each === LISTS.first ? "plain" : "muted"}
              onClick={nothing}
            />
          ))}
        </ListRows>
      ),
    ],
    [
      "On a tint, one chosen",
      () => (
        <ListRows label={LISTS.visits} tint>
          {[LISTS.first, LISTS.second].map((each) => (
            <ListRow
              key={each.title}
              title={each.title}
              meta={each.meta}
              end={each.end}
              current={each === LISTS.first}
              onClick={nothing}
            />
          ))}
        </ListRows>
      ),
    ],
  ]),
  ...shown("ViewRows", [[STATES.rest, () => viewRows(PAYMENTS)]]),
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
                title={LISTS.orders[1].name}
                meta={LISTS.orders[1].meta}
                label={LISTS.orders[1].name}
              >
                {LISTS.orders[1].pieces.map((piece) => (
                  <ListRow key={piece.name} title={piece.name} end={piece.count} endTone="plain" />
                ))}
              </ExpandListRow>
            </ListRows>
          ),
        ] as const,
    ),
  ]),
  ...shown("DecisionQueue", [
    ["Three to decide", () => deciding("no-show")],
    // Its row: a link from a task leads there.
    reached(() => deciding("no-show-reached", PAYMENTS.slice(0, 1)), 1),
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
  ...shown("NumberedSteps", [
    [STATES.rest, () => <NumberedSteps steps={LISTS.steps} />],
    [STATES.lines, () => <NumberedSteps steps={[LONG_LINE]} />],
    ["Dots", () => <NumberedSteps mark="dot" steps={LISTS.points} />],
    ["Ticks", () => <NumberedSteps mark="tick" steps={LISTS.points} />],
    ["Titles and a picture", () => <Titled />],
  ]),
  ...shown("StepTile", [
    ["Numbered, with a picture", () => <Tile number={LISTS.tile.number} />],
    ["Words alone", () => <Tile />],
  ]),
  ...shown("WholeWords", [
    [
      STATES.lines,
      () => (
        <p>
          <WholeWords text={LISTS.hyphened} />
        </p>
      ),
    ],
  ]),
]);

/** Tables, and what stands over, beneath and in them. */
export const tables: readonly Sample[] = onCards(IN_PANELS, [
  ...shown("Table", [
    [STATES.rest, () => <WithView>{paymentsTable}</WithView>],
    ["One row", () => <WithView rows={PAYMENTS.slice(0, 1)}>{paymentsTable}</WithView>],
    [STATES.busy, () => <PanelLoading />],
    [
      "Plain",
      () => (
        <Table plain className={styles.plainTable}>
          <tbody>
            <tr>
              <th scope="row">{PEOPLE.rohan}</th>
              <td>{LISTS.first.end}</td>
            </tr>
            <tr>
              <th scope="row">{PEOPLE.karan}</th>
              <td>
                <NoValue />
              </td>
            </tr>
          </tbody>
        </Table>
      ),
    ],
    ["A row with a rule", () => oneRow(PEOPLE.karan, LISTS.second.end, { rule: rowRule("error") })],
    [STATES.chosen, () => <WithChoosing>{oneToChoose}</WithChoosing>],
    [STATES.long, () => oneRow(LONG_NAME, LONG_LINE)],
  ]),
  ...shown("TableScroll", [
    [STATES.rest, () => scrolled("library-scroll")],
    ["Wider than its panel", () => wider("library-scroll-wide")],
    reached(() => wider("library-scroll-reached")),
    ...named("Plain", [reached(() => wider("library-scroll-plain", drawing))]),
  ]),
  ...shown("ExpandRows", [
    ["One open, one folded", () => <OrdersTable />],
    over(() => <OrdersTable only={0} />),
    pressed(() => <OrdersTable only={0} />),
    reached(() => <OrdersTable only={0} />),
    ...named(STATES.open, [over(() => <OrdersTable only={1} />), pressed(() => <OrdersTable only={1} />)]),
  ]),
  ...shown("ExpandedRow", [[STATES.open, () => <OrdersTable only={1} />]]),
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
    [STATES.long, () => headed(<RowHead>{LONG_NAME}</RowHead>)],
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
          { look: ACTIONS },
        ),
    ],
  ]),
  ...shown("CellDetail", [
    [
      STATES.rest,
      () =>
        oneRow(
          PEOPLE.rohan,
          <>
            <Badge tone="done">{LISTS.third.end}</Badge>
            <CellDetail name={LISTS.city}>{FIELDS.cities[0]}</CellDetail>
          </>,
        ),
    ],
  ]),
  ...shown("NoValue", [[STATES.empty, () => oneRow(PEOPLE.rohan, <NoValue />)]]),
  ...shown("SortButton", [
    ["Smallest first", () => sorted("ascending")],
    ["Largest first", () => sorted("descending")],
    over(() => sorted()),
    reached(() => sorted("ascending")),
  ]),
  ...shown("SortHeads", [[STATES.rest, () => <WithView rows={PAYMENTS.slice(0, 1)}>{paymentsTable}</WithView>]]),
  ...shown("SortOnce", [["Once a head gives way", sortOnce], reached(sortOnce)]),
  ...shown("Narrowing", [
    [STATES.rest, () => <WithView>{narrowing}</WithView>],
    ["Once a head gives way", tight],
    // The sort's icon, after the search and the one choice.
    over(tight, 2),
    reached(tight, 2),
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
  ...shown("TableTotal", [[STATES.rest, () => <WithView rows={PAYMENTS.slice(0, 1)}>{paymentsTable}</WithView>]]),
  ...shown("ListTotal", [
    [
      STATES.rest,
      () => (
        <WithView>
          {(view) => (
            <>
              {viewRows(view.shown)}
              <ListTotal view={view} />
            </>
          )}
        </WithView>
      ),
    ],
  ]),
  ...shown("TableEnd", [
    ["More to show", () => <WithView page={1}>{(view) => <TableEnd view={view} />}</WithView>],
    [STATES.empty, () => <WithView rows={[]}>{(view) => <TableEnd view={view} empty={LISTS.nothing} />}</WithView>],
    [
      "A page of many",
      () => <TableEnd foot={{ from: 51, to: 100, total: 312, onPrevious: nothing, onNext: nothing }} />,
    ],
    ["The last page", () => <TableEnd foot={{ from: 301, to: 312, total: 312, onPrevious: nothing }} />],
  ]),
  ...choosing,
  ...shown("SelectionBar", [
    [
      STATES.chosen,
      () => (
        <SelectionBar count={2} onClear={nothing}>
          <Button variant="secondary" size="control">
            {ACTS.send}
          </Button>
        </SelectionBar>
      ),
    ],
  ]),
]);
