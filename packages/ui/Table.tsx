// The ops console's table: rows of one height, the head's names small and muted over a rule and held in view as the
// rows scroll, a row marked under the pointer, and a figure set right in figures of one width. A row opens where its
// name does, a page or a drawer. Each column's head says how wide it is by what it holds (ColumnWidth). On a phone each
// row is a card, every value beside its column's name (./table.module.css).

import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { Checkbox } from "./Field.tsx";
import { typeLook } from "./type.ts";
import styles from "./table.module.css";
import type { ColumnWidth, GivesWay } from "./useTableView.ts";

/** What a cell's head says aloud: its words, less any hidden from a screen reader, as a sort's arrow is. */
function spokenText(node: Node): string {
  if (node instanceof Element && node.getAttribute("aria-hidden") === "true") return "";
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  return Array.from(node.childNodes).map(spokenText).join("");
}

/** How many of a column's rows are looked at to tell it is a column of figures. */
const FIGURE_SAMPLE = 12;

/**
 * Sets a column's head right where its cells are figures, set right, so a head stands over its figures however the
 * table was drawn. A phone's cards set every value right, so there the heads are left as they are.
 */
function alignHeads(table: HTMLTableElement): void {
  const right = new Map<number, boolean>();
  const rows = Array.from(table.tBodies).flatMap((body) => Array.from(body.rows).slice(0, FIGURE_SAMPLE));
  for (const row of rows) {
    let at = 0;
    for (const cell of Array.from(row.cells)) {
      const style = getComputedStyle(cell);
      if (style.display === "flex") return;
      if (cell.colSpan === 1 && cell.textContent.trim() !== "") {
        right.set(at, (right.get(at) ?? true) && style.textAlign === "right");
      }
      at += cell.colSpan;
    }
  }
  let at = 0;
  for (const head of Array.from(table.tHead?.rows[0]?.cells ?? [])) {
    const figures = head.colSpan === 1 && right.get(at) === true;
    if (figures && head.dataset.figure === undefined) head.dataset.figure = "";
    if (!figures && head.dataset.figure !== undefined) delete head.dataset.figure;
    at += head.colSpan;
  }
}

/** Names each cell beneath the heads by its column's (data-label), so a row read as a card says what each value is. */
function nameCells(table: HTMLTableElement): void {
  const heads: string[] = [];
  for (const cell of Array.from(table.tHead?.rows[0]?.cells ?? [])) {
    const name = spokenText(cell).trim();
    for (let span = 0; span < cell.colSpan; span += 1) heads.push(name);
  }
  const beneath = [...Array.from(table.tBodies), ...(table.tFoot === null ? [] : [table.tFoot])];
  for (const part of beneath) {
    for (const row of Array.from(part.rows)) {
      let at = 0;
      for (const cell of Array.from(row.cells)) {
        const name = heads[at] ?? "";
        if (cell.dataset.label !== name) cell.dataset.label = name;
        at += cell.colSpan;
      }
    }
  }
  alignHeads(table);
}

/**
 * `plain` keeps a table's meaning and none of the console's look, for a table that is a drawing of its own: the
 * dispatch board's week, or a sheet printed for a supplier. `controls` is for rows that hold boxes and buttons, which
 * make the row's height: its cells have no room above or below, and the first and last sit in from the panel's edge.
 * `fixed` keeps the widths the caller's class gives the head's cells, whatever the rows hold: a list and the one set
 * apart beneath it (./Apart.tsx), given the same class, line up column for column.
 */
export function Table({
  className,
  plain = false,
  controls = false,
  fixed = false,
  children,
}: {
  className?: string | undefined;
  plain?: boolean;
  controls?: boolean;
  fixed?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLTableElement>(null);
  // The cells are named as the rows come and go, so a card names every value however the table changed.
  useEffect(() => {
    const table = ref.current;
    if (table === null || plain) return;
    nameCells(table);
    const watch = new MutationObserver(() => {
      nameCells(table);
    });
    watch.observe(table, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
    };
  }, [plain]);
  return (
    <table
      ref={ref}
      data-cards={plain ? undefined : ""}
      className={classes(
        plain ? styles.plain : typeLook("body", styles.table),
        controls && styles.controls,
        fixed && styles.fixed,
        className,
      )}
    >
      {children}
    </table>
  );
}

/** The table's classes, for an Astro page, which renders no component of this package's: `plain` as Table takes it. */
export const tableLook = ({ plain = false, className }: { plain?: boolean; className?: string } = {}): string =>
  classes(plain ? styles.plain : typeLook("body", styles.table), className);

/**
 * A table wider than its panel, scrolled sideways inside it. The keyboard can reach it, so the columns past the edge
 * can be scrolled to with the arrow keys, and it is named by its panel's title (`labelledBy`).
 */
export function TableScroll({ labelledBy, children }: { readonly labelledBy: string; readonly children: ReactNode }) {
  return (
    // A region the keyboard must reach to scroll it (WCAG 2.1.1): it holds no control of its own to take the focus. Its
    // panel knows it by data-table, and lets it run to its foot (./panel.module.css).
    // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex
    <div className={styles.scroll} tabIndex={0} role="group" aria-labelledby={labelledBy} data-table="">
      {children}
    </div>
  );
}

/**
 * A row's first cell, which names the row: a screen reader says it before each of the row's other cells. A line beneath
 * the name, as a client's mobile, where it has one, and a mark before both, as their initials.
 */
export function RowHead({
  meta,
  mark,
  children,
}: {
  readonly meta?: ReactNode;
  readonly mark?: ReactNode;
  readonly children: ReactNode;
}) {
  const named = (
    <>
      <span className={styles.rowName}>{children}</span>
      {meta !== undefined && <span className={typeLook("caption", styles.rowHeadMeta)}>{meta}</span>}
    </>
  );
  return (
    <th scope="row">
      {mark === undefined ? (
        named
      ) : (
        <span className={styles.rowHeadMarked}>
          {mark}
          <span>{named}</span>
        </span>
      )}
    </th>
  );
}

/**
 * The words in a row's head cell that open what the row is about in a drawer, what it is over a line of detail. As a
 * row's name does, it reaches over the whole row, the row's other links and buttons above it (./table.module.css).
 */
export function RowOpener({
  onOpen,
  meta,
  children,
}: {
  readonly onOpen: () => void;
  readonly meta?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <button type="button" className={styles.opener} aria-haspopup="dialog" onClick={onOpen}>
      <span className={styles.openerTitle}>{children}</span>
      {meta !== undefined && <span className={typeLook("secondary", styles.openerMeta)}>{meta}</span>}
    </button>
  );
}

const GIVES_WAY: Record<GivesWay, string | undefined> = {
  early: styles.givesEarly,
  first: styles.givesFirst,
  second: styles.givesSecond,
  third: styles.givesThird,
};

const BENEATH: Record<GivesWay, string | undefined> = {
  early: styles.beneathEarly,
  first: styles.beneathFirst,
  second: styles.beneathSecond,
  third: styles.beneathThird,
};

/** The class of a column that gives way, on its head and on each of its cells, whose value CellDetail's `once` draws. */
export const givesWay = (when: GivesWay | undefined): string | undefined =>
  when === undefined ? undefined : GIVES_WAY[when];

interface CellDetailProps {
  /** The value of a column that gives way, drawn here once it has. */
  readonly once?: GivesWay;
  /** That column's name, where the value alone would not say what it is: "Refunded: Rs. 200". */
  readonly name?: string;
  readonly children: ReactNode;
}

/** A line of detail beneath a cell's value, as a row opener's beneath its name: a step below, smaller and muted. */
export function CellDetail({ once, name, children }: CellDetailProps) {
  return (
    <span className={classes(typeLook("secondary", styles.openerMeta), once !== undefined && BENEATH[once])}>
      {name !== undefined && `${name}: `}
      {children}
    </span>
  );
}

/** A column of figures, right aligned, as every board sets a count or an amount. */
export const FIGURE = styles.figure;

/** A total's cell (./TableTools.tsx's TableTotal), whose sums may stand one over the next. */
export const SUM = styles.sum;

/** The same where the column adds up to nothing itself, and only its neighbour's total comes beneath: none on a card. */
export const NO_SUM = styles.noSum;

/** A total with rows beneath it, of what the table's rows leave out (./TableTools.tsx's FootRow), and those rows. */
export const FOOT = {
  over: styles.footOver,
  row: styles.footRow,
  sum: styles.footSum,
  name: styles.footName,
  note: styles.footNote,
};

/** The cell of a row's own buttons, as a payment's Refund: as wide as they are; on a phone's card at the edge, unnamed. */
export const ACTIONS = styles.actions;

/** The column of the boxes that choose rows, its head and its cells (./ChosenActions.tsx). */
export const CHOOSE = styles.choose;

export type { ColumnWidth, GivesWay };

/**
 * A head's box that ticks every row shown. At a desk its column says what it ticks, so it is named aloud alone; on a
 * phone's cards the heads are read aloud only, so its words stand beside it, and a press on them ticks it too.
 */
export function ChooseAll({
  label,
  ...box
}: Omit<ComponentProps<typeof Checkbox>, "label" | "aria-label"> & { readonly label: string }) {
  return (
    <label className={styles.chooseAll}>
      <Checkbox {...box} aria-label={label} />
      <span className={styles.chooseAllWords} aria-hidden="true">
        {label}
      </span>
    </label>
  );
}

const WIDTHS: Record<ColumnWidth, string | undefined> = {
  count: styles.widthCount,
  short: styles.widthShort,
  amount: styles.widthAmount,
  state: styles.widthState,
  fit: styles.widthFit,
};

/** A head cell's class for its column's width, none for the column that takes what is left: `columnWidth("amount")`. */
export const columnWidth = (width: ColumnWidth | undefined): string | undefined =>
  width === undefined ? undefined : WIDTHS[width];

/** A body row that cannot be chosen, its words muted, as a pincode already added: `<tr className={MUTED_ROW}>`. */
export const MUTED_ROW = styles.muted;

/** A row's buttons, side by side at the row's end, in an ACTIONS cell; on a phone's card they run on where they must. */
export function RowActions({ children }: { readonly children: ReactNode }) {
  return <span className={styles.rowActions}>{children}</span>;
}

/**
 * How pressing a row is, as a rule down its first edge: attention for what waits on someone, warning drawn as it is,
 * error for what is late or failed. A row with none has no rule. ListRow draws the same rule on a phone.
 */
export type RuleTone = "attention" | "warning" | "error";

const RULES: Readonly<Record<RuleTone, string | undefined>> = {
  attention: styles.ruleAttention,
  warning: styles.ruleAttention,
  error: styles.ruleError,
};

/** A body row's class for its rule: `<tr className={rowRule(tone)}>`. */
export const rowRule = (tone: RuleTone | undefined): string | undefined =>
  tone === undefined ? undefined : RULES[tone];

const ARROWS = { ascending: "↑", descending: "↓" } as const;

/**
 * A column head's name as the button that sorts by it, with the arrow of the order it sorts in. Its `th` carries
 * aria-sort, which a screen reader reads.
 */
export function SortButton({
  direction,
  onSort,
  children,
}: {
  readonly direction: "ascending" | "descending" | undefined;
  readonly onSort: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button type="button" className={styles.sort} onClick={onSort}>
      {children}
      {direction !== undefined && <span aria-hidden="true">{ARROWS[direction]}</span>}
    </button>
  );
}
