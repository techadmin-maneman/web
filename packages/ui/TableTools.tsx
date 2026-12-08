// A long table's heads that sort, the bar above it that narrows it, and the button beneath it that shows the next
// page (./useTableView.ts). A head sorts on a press and reverses on the next; aria-sort says which way it runs.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "./EmptyState.tsx";
import { TextButton } from "./TextLink.tsx";
import { Field, Select } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { SearchInput } from "./SearchInput.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { columnWidth, FIGURE, givesWay, SortButton } from "./Table.tsx";
import { classes } from "./classes.ts";
import type { ReactNode } from "react";
import { tables as copy } from "./words.ts";
import type { GivesWay, TableView } from "./useTableView.ts";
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
  first: styles.sortsFirst,
  second: styles.sortsSecond,
  third: styles.sortsThird,
};

/** When the first head that sorts gives way as the table narrows; undefined where none does. */
function sortGivesWay<Row>({ columns }: TableView<Row>): GivesWay | undefined {
  const given = columns.flatMap((column) => (column.sort === undefined ? [] : [column.givesWay]));
  return (["first", "second", "third"] as const).find((when) => given.includes(when));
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

/** The search and the lists that narrow the table on one row, and at its end, once narrowed, how many rows match. */
export function Narrowing<Row>({
  view,
  label,
  search,
  className,
  children,
}: {
  view: TableView<Row>;
  label: string;
  /** The search box's own name, where the page words it; "Search" otherwise. */
  search?: string;
  className?: string;
  /** A choice of the page's own after the table's, as the period its figures count over. */
  children?: ReactNode;
}) {
  const forDesk =
    view.searchable || view.columns.some((column) => column.choice !== undefined) || children !== undefined;
  const once = sortGivesWay(view);
  const bar = (
    <Toolbar
      label={label}
      className={classes(styles.bar, forDesk ? undefined : styles.phoneBar, className)}
      end={
        view.narrowed ? (
          <>
            {copy.count(view.matching, view.total)}
            <TextButton tone="muted" compact icon={ACTION_ICONS.x} onClick={view.clear}>
              {copy.clear}
            </TextButton>
          </>
        ) : undefined
      }
    >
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
      <SortChoice view={view} inBar className={classes(styles.phoneOnly, once !== undefined && SORTS_ONCE[once])} />
      {children}
    </Toolbar>
  );
  return once === undefined ? bar : <div className={styles.sortRoom}>{bar}</div>;
}

/**
 * Beneath a long table: what is empty, where it has no rows at all (`empty`, the page's own words, else the shared
 * ones); Nothing matches, where a search or a choice left none, a magnifier in its ring; each as the console's one
 * empty state (docs/decisions/0328-a-notice-in-its-own-wash.md). Else the way to the next rows.
 */
export function TableEnd<Row>({
  view,
  empty,
  className,
}: {
  view: TableView<Row>;
  empty?: string;
  className?: string;
}) {
  if (view.total === 0) return <EmptyState look="panel" line={empty ?? copy.empty} />;
  if (view.matching === 0) return <EmptyState look="panel" icon={ACTION_ICONS.search} line={copy.none} />;
  if (view.more === null) return null;
  return (
    <p className={classes(styles.end, className)}>
      <TextButton tone="muted" compact icon={ACTION_ICONS.chevronDown} onClick={view.more}>
        {copy.more}
      </TextButton>
    </p>
  );
}
