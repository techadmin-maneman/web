// A long table's view of its rows: sorted by a column, narrowed by a search, by the few values of a column and by a
// period, and shown a page at a time. The rows are what the API sent; nothing here asks it again (./TableTools.tsx
// draws it).

import { useState } from "react";

type Direction = "ascending" | "descending";

/**
 * How wide a column is drawn (./Table.tsx's columnWidth), by what it holds: a count or a percent; a date, a city or a
 * short name; an amount or a date with its weekday; a state's badge; or a row's own buttons, as wide as they stand.
 * The column given none, a row's name or its free words, takes what is left.
 */
export type ColumnWidth = "count" | "short" | "amount" | "state" | "fit";

/**
 * When a column gives way as its table narrows, the first of them or a later (./Table.tsx's givesWay): its value then
 * stands beneath another column's, so no row's buttons, kept at the table's edge, cover it. "early" is for a table of
 * many columns, which a whole page beside the menu on a smaller laptop does not hold.
 */
export type GivesWay = "early" | "first" | "second" | "third";

/** Two days, the first and the last included; as a choice, "" for an end left open. */
export interface Period {
  readonly from: string;
  readonly to: string;
}

/** Every day: neither end chosen. */
export const ANY_DAY: Period = { from: "", to: "" };

/** Whether either end of a period is chosen. */
export const someDays = ({ from, to }: Period): boolean => from !== "" || to !== "";

/** A column of a table: its head, and what of a row it sorts and narrows by. */
export interface Column<Row> {
  readonly label: string;
  /** The value a row sorts by; without one the column doesn't sort. */
  readonly sort?: (row: Row) => string | number;
  /** The word a row shows in a column of few values, which a list narrows to; without one it has no list. */
  readonly choice?: (row: Row) => string;
  /** The list's word for every value, where the column has its own; "City: All" otherwise. */
  readonly all?: string;
  /**
   * The row's day in India, or the first and last of the days it covers: the table then narrows to a period. Null for
   * a row with none, left out once a period is chosen. One column of a table has it.
   */
  readonly day?: (row: Row) => string | readonly [string, string] | null;
  /** What the column comes to over every row that matches, shown or not, for the table's last row (TableTotal). */
  readonly total?: (rows: readonly Row[]) => string;
  /** A column of figures, set right. */
  readonly figure?: boolean;
  /** How wide the column is drawn, by what it holds; the row's name, or a column of free words, has none. */
  readonly width?: ColumnWidth;
  /** Drawn beneath another column's value, as a member's city is beneath their name: it narrows and sorts, with no head. */
  readonly beneath?: boolean;
  /** When it gives way as the table narrows: its head goes, and the bar's list sorts by it. */
  readonly givesWay?: GivesWay | undefined;
  /** The head of the column its value then stands beneath, as its total does; the one before it, unless said. */
  readonly under?: string;
  /** The head's own class, where the table styles its columns. */
  readonly className?: string;
}

export interface Sorted {
  readonly column: number;
  readonly direction: Direction;
}

export interface TableView<Row> {
  readonly columns: readonly Column<Row>[];
  /** The rows to draw: narrowed, sorted, and cut to the page. */
  readonly shown: readonly Row[];
  /** Every row that matches, those past the page too. */
  readonly matched: readonly Row[];
  readonly matching: number;
  /** Whether the search, the lists and the period would keep a row, though it is not one of the table's. */
  readonly keeps: (row: Row) => boolean;
  readonly total: number;
  readonly sorted: Sorted | null;
  readonly sortBy: (column: number) => void;
  /** Sorts by a column one way, or back to the rows' own order: a phone's choice of order, where no head is shown. */
  readonly sortTo: (sorted: Sorted | null) => void;
  readonly searchable: boolean;
  readonly search: string;
  readonly setSearch: (search: string) => void;
  readonly chosen: Readonly<Record<number, string>>;
  readonly choose: (column: number, value: string) => void;
  /** The values a column's list offers, from the rows themselves. */
  readonly options: (column: number) => readonly string[];
  readonly period: Period;
  readonly setPeriod: (period: Period) => void;
  /** The rows are those of the period chosen alone, as the page asked the API for them (the `period` option). */
  readonly asked: boolean;
  readonly narrowed: boolean;
  readonly clear: () => void;
  /** Shows the next page; null once every matching row is shown. */
  readonly more: (() => void) | null;
}

const PAGE = 50;

/** A sort as it is kept: by its column's head as well, which finds the column again once the columns change. */
export interface KeptSort extends Sorted {
  readonly head: string | undefined;
}

export const keptBy = <Row>(sorted: Sorted | null, columns: readonly Column<Row>[]): KeptSort | null =>
  sorted === null ? null : { ...sorted, head: columns[sorted.column]?.label };

/**
 * The sort on the columns as they are now: on its head's column, so one that arrives before it later (read after the
 * rows) leaves the rows sorted by the same column; at its place where no column has that head.
 */
export function sortedOn<Row>(kept: KeptSort | null, columns: readonly Column<Row>[]): Sorted | null {
  if (kept === null) return null;
  const at = columns.findIndex((column) => column.label === kept.head);
  return { column: at === -1 ? kept.column : at, direction: kept.direction };
}

const collator = new Intl.Collator("en-IN", { numeric: true, sensitivity: "base" });

function compare(a: string | number, b: string | number): number {
  return typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));
}

/** Whether a row's day, or any of the days it covers, is in the period. */
export function fallsWithin(day: string | readonly [string, string] | null, period: Period): boolean {
  if (!someDays(period)) return true;
  if (day === null) return false;
  const [first, last] = typeof day === "string" ? [day, day] : day;
  return (period.from === "" || last >= period.from) && (period.to === "" || first <= period.to);
}

/** A value a line keeps whole (@maneman/web-kit/kept-whole) found by the words typed with a plain space, or pasted. */
const plain = (text: string) => text.replaceAll(" ", " ").toLowerCase();

/** The rows in the order a column sorts them, one way or the other; as they came where it sorts by nothing. */
function inOrder<Row>(rows: readonly Row[], columns: readonly Column<Row>[], sorted: Sorted | null): readonly Row[] {
  const by = sorted === null ? undefined : columns[sorted.column]?.sort;
  if (sorted === null || by === undefined) return rows;
  return [...rows].sort((a, b) => (sorted.direction === "ascending" ? 1 : -1) * compare(by(a), by(b)));
}

/** The period the table narrows to: its own, or the one the page keeps and asks the API for. */
function usePeriod(asked: { readonly chosen: Period; readonly choose: (period: Period) => void } | undefined) {
  const [own, setOwn] = useState(ANY_DAY);
  return { period: asked?.chosen ?? own, setPeriodTo: asked?.choose ?? setOwn, asked: asked !== undefined };
}

/** The rows a period, the lists and the words typed leave, in the order they came. */
function narrow<Row>(
  rows: readonly Row[],
  columns: readonly Column<Row>[],
  by: { chosen: Readonly<Record<number, string>>; period: Period; words: string; read?: (row: Row) => string },
): readonly Row[] {
  const dayOf = columns.find((column) => column.day !== undefined)?.day;
  return rows.filter(
    (row) =>
      (dayOf === undefined || fallsWithin(dayOf(row), by.period)) &&
      Object.entries(by.chosen).every(([column, value]) => columns[Number(column)]?.choice?.(row) === value) &&
      (by.words === "" || by.read === undefined || plain(by.read(row)).includes(by.words)),
  );
}

export function useTableView<Row>(
  rows: readonly Row[],
  columns: readonly Column<Row>[],
  options: {
    /** The words a search reads of a row; without it there is no search box. */
    readonly search?: (row: Row) => string;
    /** The order before anyone sorts; without it, the order the rows came in. */
    readonly sorted?: Sorted;
    readonly page?: number;
    /** What each column narrows to at first, by its place among them, as a figure that opens its own rows asks. */
    readonly chosen?: Readonly<Record<number, string>>;
    /** The period, where the page keeps it: the rows are too many to send whole, so it asks the API for those days. */
    readonly period?: { readonly chosen: Period; readonly choose: (period: Period) => void };
  } = {},
): TableView<Row> {
  const page = options.page ?? PAGE;
  const [kept, setKept] = useState<KeptSort | null>(() => keptBy(options.sorted ?? null, columns));
  const sorted = sortedOn(kept, columns);
  const setSorted = (next: Sorted | null) => {
    setKept(keptBy(next, columns));
  };
  const [search, setSearchTo] = useState("");
  const [chosen, setChosen] = useState<Readonly<Record<number, string>>>(options.chosen ?? {});
  const { period, setPeriodTo, asked } = usePeriod(options.period);
  const [limit, setLimit] = useState(page);

  const words = plain(search.trim());
  const keptOf = (among: readonly Row[]) => narrow(among, columns, { chosen, period, words, read: options.search });
  const matching = keptOf(rows);
  const ordered = inOrder(matching, columns, sorted);

  return {
    columns,
    shown: ordered.slice(0, limit),
    matched: matching,
    matching: matching.length,
    keeps: (row) => keptOf([row]).length > 0,
    total: rows.length,
    sorted,
    sortBy: (column) => {
      setSorted(
        sorted?.column === column
          ? { column, direction: sorted.direction === "ascending" ? "descending" : "ascending" }
          : { column, direction: "ascending" },
      );
    },
    sortTo: setSorted,
    searchable: options.search !== undefined,
    search,
    setSearch: (next) => {
      setSearchTo(next);
      setLimit(page);
    },
    chosen,
    choose: (column, value) => {
      setChosen(Object.fromEntries(Object.entries({ ...chosen, [column]: value }).filter(([, each]) => each !== "")));
      setLimit(page);
    },
    options: (column) => {
      const choice = columns[column]?.choice;
      if (choice === undefined) return [];
      // The one chosen stays in its list though the rows no longer hold it, so the list says what it narrows to.
      return [...new Set([...rows.map(choice), chosen[column] ?? ""])].filter((value) => value !== "").sort(compare);
    },
    period,
    setPeriod: (next) => {
      setPeriodTo(next);
      setLimit(page);
    },
    asked: asked && someDays(period),
    narrowed: words !== "" || Object.keys(chosen).length > 0 || someDays(period),
    clear: () => {
      setSearchTo("");
      setChosen({});
      setPeriodTo(ANY_DAY);
      setLimit(page);
    },
    more:
      ordered.length > limit
        ? () => {
            setLimit(limit + page);
          }
        : null,
  };
}
