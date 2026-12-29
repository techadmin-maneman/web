// A long table's heads that sort, the bar above it that narrows it, the total at its foot, and the button beneath it
// that shows the next page (./useTableView.ts). A head sorts on a press and reverses on the next; aria-sort says which
// way it runs.

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { Button } from "./Button.tsx";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { DateRange } from "./DateRange.tsx";
import { EmptyState } from "./EmptyState.tsx";
import { Field, Select } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { SearchInput } from "./SearchInput.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { CellDetail, columnWidth, FIGURE, givesWay, SortButton, SUM, Table } from "./Table.tsx";
import { classes } from "./classes.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CountSaid } from "./count-said.tsx";
import { hiddenLook } from "./VisuallyHidden.tsx";
import { LIST_TOOLS, tables as copy } from "./words.ts";
import type { Column, GivesWay, Period, TableView } from "./useTableView.ts";
import { typeLook } from "./type.ts";
import table from "./table.module.css";
import styles from "./table-tools.module.css";

/** The table's column heads, each that sorts a button; the caller's row holds them, with any of its own. */
export function SortHeads<Row>({ view, className }: { view: TableView<Row>; className?: string }) {
  return view.columns.map((column, at) => {
    if (column.beneath === true) return null;
    const head = classes(
      className,
      column.className,
      column.figure === true ? FIGURE : undefined,
      columnWidth(column.width),
      givesWay(column.givesWay),
    );
    if (column.sort === undefined) {
      return (
        <th key={column.label} scope="col" className={head}>
          {column.label}
        </th>
      );
    }
    const direction = view.sorted?.column === at ? view.sorted.direction : undefined;
    return (
      <th key={column.label} scope="col" className={head} aria-sort={direction ?? "none"}>
        <SortButton
          direction={direction}
          onSort={() => {
            view.sortBy(at);
          }}
        >
          {column.label}
        </SortButton>
      </th>
    );
  });
}

/** The class that draws the order's choice once the table has lost a head that sorts, as its columns give way. */
const SORTS_ONCE: Record<GivesWay, string | undefined> = {
  early: styles.sortsEarly,
  first: styles.sortsFirst,
  second: styles.sortsSecond,
  third: styles.sortsThird,
};

/** When the first head that sorts gives way as the table narrows; undefined where none does. */
function sortGivesWay<Row>({ columns }: TableView<Row>): GivesWay | undefined {
  const given = columns.flatMap((column) => (column.sort === undefined ? [] : [column.givesWay]));
  return (["early", "first", "second", "third"] as const).find((when) => given.includes(when));
}

/**
 * The order where a head that sorts is not shown: on a phone, whose rows are cards or list rows, and in a table narrow
 * enough for a column to have given way. Each column that sorts, either way, as the heads' arrows say. `inBar`: at a
 * desk it is its icon, the order in force shown on hover or focus, so the bar keeps to its line.
 */
function SortChoice<Row>({
  view,
  inBar = false,
  className,
}: {
  view: TableView<Row>;
  inBar?: boolean;
  className: string | undefined;
}) {
  const sorting = view.columns.flatMap((column, at) => (column.sort === undefined ? [] : [{ column, at }]));
  if (sorting.length === 0) return null;
  const { sorted } = view;
  const value = sorted === null ? "" : `${String(sorted.column)}:${sorted.direction}`;
  const words =
    sorted === null
      ? copy.asListed
      : copy.sortedAs(view.columns[sorted.column]?.label ?? "", sorted.direction === "ascending");
  return (
    <Field label={copy.sortBy} labelHidden className={className}>
      {(control) => (
        <div className={classes(inBar && styles.sortIcon, sorted !== null && styles.sorted)}>
          {inBar && <Icon className={styles.sortMark} d={ACTION_ICONS.arrowUpDown} size="sm" />}
          <Select
            {...control}
            width="choice"
            pill
            data-tip={inBar ? words : undefined}
            value={value}
            onChange={(event) => {
              const [column = "", direction] = event.currentTarget.value.split(":");
              view.sortTo(
                column === ""
                  ? null
                  : { column: Number(column), direction: direction === "descending" ? "descending" : "ascending" },
              );
            }}
          >
            <option value="">{copy.asListed}</option>
            {sorting.flatMap(({ column, at }) =>
              (["ascending", "descending"] as const).map((direction) => (
                <option key={`${String(at)}:${direction}`} value={`${String(at)}:${direction}`}>
                  {copy.sortedAs(column.label, direction === "ascending")}
                </option>
              )),
            )}
          </Select>
        </div>
      )}
    </Field>
  );
}

/** In a table with no bar above it, inside its TableScroll: its order's choice, once a head that sorts has given way. */
export function SortOnce<Row>({ view }: { view: TableView<Row> }) {
  const once = sortGivesWay(view);
  if (once === undefined) return null;
  return <SortChoice view={view} className={classes(styles.sortAlone, SORTS_ONCE[once])} />;
}

/** A period to narrow rows to, either end left open: "Any date" until a day is chosen. */
export function PeriodRange(props: {
  readonly period: Period;
  readonly onPeriod: (period: Period) => void;
  /** Which of a row's days it is, said on the pill, where the page has more than one: "Joined". */
  readonly label?: string;
  /** The pill's words while no day is chosen, where they name it: "Any join date". */
  readonly any?: string;
}) {
  const { label, any, period, onPeriod } = props;
  return (
    <DateRange label={label ?? copy.period} named={label !== undefined} any={any} range={period} onRange={onPeriod} />
  );
}

/**
 * The search, the lists and the period that narrow the table on one row, and at its end, once narrowed, how many rows
 * match.
 */
export function Narrowing<Row, Sorting = Row>({
  view,
  sorting,
  label,
  search,
  finding,
  className,
  waiting,
  children,
}: {
  view: TableView<Row>;
  /** The rows its order sorts, where the table sums up those it narrows, a row a kind (./ExpandRows.tsx). */
  sorting?: TableView<Sorting>;
  label: string;
  /** The search box's own name, where the page words it; "Search" otherwise. */
  search?: string;
  /** A search the page sends to the API itself, in place of the table's over its own rows. */
  finding?: ReactNode;
  className?: string;
  /** Before the rows come: drawn where it will stand, and not yet usable. */
  waiting?: boolean;
  /** A choice of the page's own after the table's, as the period its figures count over. */
  children?: ReactNode;
}) {
  const dated = view.columns.some((column) => column.day !== undefined);
  const forDesk =
    view.searchable || dated || view.columns.some((column) => column.choice !== undefined) || children !== undefined;
  const once = sorting === undefined ? sortGivesWay(view) : sortGivesWay(sorting);
  const orderLook = classes(styles.phoneOnly, once !== undefined && SORTS_ONCE[once]);
  // Of rows the API was asked for by their days, a count of them all says nothing, nor does one of none while they come.
  const counted = view.total > 0 && !(view.asked && view.matching === view.total);
  const count = view.narrowed && counted ? copy.count(view.matching, view.total) : undefined;
  const bar = (
    <Toolbar
      label={label}
      waiting={waiting}
      className={classes(styles.bar, forDesk ? undefined : styles.phoneBar, className)}
      end={count}
      onClear={view.narrowed ? view.clear : undefined}
    >
      {finding}
      {view.searchable && <SearchInput label={search ?? copy.search} value={view.search} onChange={view.setSearch} />}
      {view.columns.map(
        (column, at) =>
          column.choice !== undefined && (
            <Field key={column.label} label={column.label} labelHidden>
              {(control) => (
                <Select
                  {...control}
                  width="choice"
                  pill
                  value={view.chosen[at] ?? ""}
                  onChange={(event) => {
                    view.choose(at, event.currentTarget.value);
                  }}
                >
                  <option value="">{column.all ?? copy.allOf(column.label)}</option>
                  {view.options(at).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ),
      )}
      {dated && <PeriodRange period={view.period} onPeriod={view.setPeriod} />}
      {children}
      {sorting === undefined ? (
        <SortChoice view={view} inBar className={orderLook} />
      ) : (
        <SortChoice view={sorting} inBar className={orderLook} />
      )}
      <CountSaid words={count ?? ""} />
    </Toolbar>
  );
  return once === undefined ? bar : <div className={styles.sortRoom}>{bar}</div>;
}

/** The columns whose totals move beneath the column at `at` as the table narrows, as their values do. */
const movingBeneath = <Row,>(drawn: readonly Column<Row>[], at: number): readonly Column<Row>[] =>
  drawn.filter(
    ({ total, givesWay: when, under }, nth) =>
      total !== undefined && when !== undefined && (under === undefined ? nth === at + 1 : under === drawn[at]?.label),
  );

/** Those totals, each by its column's name, beneath the column's own. */
function TotalsBeneath<Row>({ view, drawn, at }: { view: TableView<Row>; drawn: readonly Column<Row>[]; at: number }) {
  return movingBeneath(drawn, at).map(
    ({ label, total, givesWay: when }) =>
      total !== undefined &&
      when !== undefined && (
        <CellDetail key={label} once={when} name={label}>
          {keptWhole(total(view.matched))}
        </CellDetail>
      ),
  );
}

/**
 * How many columns the total's name stands across: its own and those after it with nothing to add up, so a long name
 * takes no room from the rows above. It stops at one that gives way, or that a total moves beneath.
 */
function nameSpan<Row>(drawn: readonly Column<Row>[]): number {
  const stop = drawn.findIndex(
    (column, at) =>
      at > 0 && (column.total !== undefined || column.givesWay !== undefined || movingBeneath(drawn, at).length > 0),
  );
  return stop === -1 ? 1 : stop;
}

/** A row beneath the total, of what the table's rows leave out: its name, a word on it, and a figure in one column. */
export interface FootRow {
  readonly label: string;
  readonly note?: string;
  /** The head of the column its figure stands in. */
  readonly column: string;
  readonly figure: ReactNode;
  /** Ruled off from the rows above it, as what they all come to. */
  readonly sum?: boolean;
}

/** The cells of a row beneath the total, its figure moving beneath another column's as the column's own values do. */
function FootCells<Row>({ row, drawn, span }: { row: FootRow; drawn: readonly Column<Row>[]; span: number }) {
  const at = drawn.findIndex((column) => column.label === row.column);
  const own = drawn[at];
  const beneath = own?.under === undefined ? at - 1 : drawn.findIndex((column) => column.label === own.under);
  return drawn.slice(span).map((column, nth) => {
    const here = span + nth;
    return (
      <td
        key={column.label}
        className={classes(here !== at && table.noSum, column.figure === true && FIGURE, givesWay(column.givesWay))}
      >
        {here === at && row.figure}
        {here === beneath && own?.givesWay !== undefined && (
          <CellDetail once={own.givesWay} name={own.label}>
            {row.figure}
          </CellDetail>
        )}
      </td>
    );
  });
}

/**
 * The table's last row: what each column that adds up comes to, over every row that matches and not the page's alone.
 * `before` and `after` are the columns the table draws beside the view's, as the boxes that tick rows and a row's
 * buttons; `rows`, any beneath the total. None where nothing matches.
 */
export function TableTotal<Row>({
  view,
  label = copy.total,
  before = 0,
  after = 0,
  rows,
}: {
  view: TableView<Row>;
  /** What the row is called, where the page has its own words for it: "Paid to date". */
  label?: string | undefined;
  before?: number;
  after?: number;
  /** Those beneath it; none while the table is narrowed, where it has them otherwise. */
  rows?: readonly FootRow[];
}) {
  const drawn = view.columns.filter((column) => column.beneath !== true);
  if (view.matching === 0 || drawn.every((column) => column.total === undefined)) return null;
  const span = nameSpan(drawn);
  return (
    <tfoot className={classes(rows !== undefined && table.footOver)}>
      <tr>
        {before > 0 && <td colSpan={before} />}
        <th scope="row" colSpan={span}>
          {label}
          <TotalsBeneath view={view} drawn={drawn} at={0} />
        </th>
        {drawn.slice(span).map((column, nth) => (
          <td
            key={column.label}
            className={classes(
              SUM,
              column.total === undefined && table.noSum,
              column.figure === true && FIGURE,
              givesWay(column.givesWay),
            )}
          >
            {column.total !== undefined && keptWhole(column.total(view.matched))}
            <TotalsBeneath view={view} drawn={drawn} at={span + nth} />
          </td>
        ))}
        {after > 0 && <td colSpan={after} />}
      </tr>
      {rows?.map((row) => (
        <tr key={row.label} className={classes(table.footRow, row.sum === true && table.footSum)}>
          {before > 0 && <td colSpan={before} />}
          <th scope="row" colSpan={span}>
            <span className={table.footName}>{row.label}</span>
            {row.note !== undefined && <span className={table.footNote}>{row.note}</span>}
          </th>
          <FootCells row={row} drawn={drawn} span={span} />
          {after > 0 && <td colSpan={after} />}
        </tr>
      ))}
    </tfoot>
  );
}

/** The same beneath a phone's list, whose rows leave most columns out (./ListRow.tsx's ViewRows): each by its name. */
export function ListTotal<Row>({ view, label }: { view: TableView<Row>; label?: string | undefined }) {
  if (view.matching === 0 || view.columns.every((column) => column.total === undefined)) return null;
  return (
    <Table>
      <thead>
        <tr>
          {view.columns.map((column) => (
            <th key={column.label} scope="col">
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <TableTotal view={view} label={label} />
    </Table>
  );
}

/** Where a list paged by the API stands, and the way to its other pages; a way not given is drawn switched off. */
export interface Foot {
  readonly from: number;
  readonly to: number;
  readonly total?: number | undefined;
  /** In place of the rows shown, where how many there are is not known: "Page 3"; null for nothing. */
  readonly words?: string | null | undefined;
  readonly onPrevious?: (() => void) | undefined;
  readonly onNext?: (() => void) | undefined;
}

const pages = LIST_TOOLS.pages;

function PagedEnd({ from, to, total, words, onPrevious, onNext }: Foot) {
  const stands = words === undefined && total !== undefined ? keptWhole(pages.range(from, to, total)) : words;
  const way = { variant: "secondary", size: "control" } as const;
  return (
    <div className={classes(styles.end, styles.paged)}>
      {stands !== null && stands !== undefined && (
        <span className={typeLook("secondary", styles.stands)}>{stands}</span>
      )}
      <Button {...way} icon={VERBS.previous} disabled={onPrevious === undefined} onClick={onPrevious}>
        {pages.previous}
      </Button>
      <Button {...way} icon={VERBS.next} disabled={onNext === undefined} onClick={onNext}>
        {pages.next}
      </Button>
    </div>
  );
}

/** A press on Show more: how many were shown before it, and of how many; "past" once what it brought is no longer so. */
type Pressed = Readonly<{ from: number; among: number }> | "past";

/** The way to the next rows, and what a press then shows, read out. The keyboard goes to that line as the way goes. */
function MoreRows<Row>({ view, className }: { view: TableView<Row>; className: string | undefined }) {
  const { more, matching } = view;
  const shown = view.shown.length;
  const line = useRef<HTMLParagraphElement>(null);
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const isEnd = more === null;
  useEffect(() => {
    // Left with the button gone, it is on what holds the line: the page, its <main>, or the drawer the list stands in.
    if (isEnd && document.activeElement?.contains(line.current) !== false) line.current?.focus({ preventScroll: true });
  }, [isEnd]);
  const isSo = pressed !== null && pressed !== "past" && pressed.among === matching && shown > pressed.from;
  if (pressed !== null && pressed !== "past" && !isSo) setPressed("past");
  if (isEnd && pressed === null) return null;
  return (
    <>
      {more !== null && (
        <p className={classes(styles.end, className)}>
          <Button
            variant="secondary"
            size="control"
            icon={VERBS.showMore}
            onClick={() => {
              setPressed({ from: shown, among: matching });
              more();
            }}
          >
            {copy.more}
          </Button>
        </p>
      )}
      <p ref={line} className={hiddenLook} role="status" tabIndex={-1}>
        {isSo ? pages.range(1, shown, matching) : ""}
      </p>
    </>
  );
}

type EndProps<Row> =
  | {
      readonly view: TableView<Row>;
      readonly empty?: string;
      readonly className?: string;
      readonly foot?: undefined;
    }
  | { readonly foot: Foot };

/**
 * Beneath a long table: what is empty, where it has no rows at all (`empty`, the page's own words, else the shared
 * ones); Nothing matches, where a search or a choice left none, a magnifier in its ring; each as the console's one
 * empty state (docs/decisions/0328-a-notice-in-its-own-wash.md). Else the way to the next rows. `foot` in place of a
 * view, for a list the API pages.
 */
export function TableEnd<Row>(props: EndProps<Row>) {
  if (props.foot !== undefined) return <PagedEnd {...props.foot} />;
  const { view, empty, className } = props;
  if (view.total === 0 && !view.asked) return <EmptyState look="panel" line={empty ?? copy.empty} />;
  if (view.matching === 0) return <EmptyState look="panel" icon={ACTION_ICONS.search} line={copy.none} />;
  return <MoreRows view={view} className={className} />;
}
