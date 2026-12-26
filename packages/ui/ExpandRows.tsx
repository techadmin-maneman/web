// A table's row that opens in place to the rows it sums up, set in beneath it under the table's own columns: a kind of
// tool and its pieces. The name is the button, its chevron pointing on while folded and down once open, and it reaches
// over the row as any row's name does (./table.module.css). On a phone the same is a list's row over a list set in to
// where its name starts.
//
//   const opened = useOpened();
//   <Table fixed>
//     <thead>…</thead>
//     {groups.map((group) => (
//       <ExpandRows key={group.key} {...opened(group.key)} name={group.name} cells={<td>{group.rows.length}</td>}>
//         {group.rows.map((row) => (
//           <ExpandedRow key={row.id} head={row.name} cells={<td>{row.figure}</td>} />
//         ))}
//       </ExpandRows>
//     ))}
//   </Table>

import { GLYPHS } from "@maneman/brand/icons";
import { useState, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { ListRow, ListRows } from "./ListRow.tsx";
import type { RuleTone } from "./Table.tsx";
import { typeLook } from "./type.ts";
import fold from "./disclosure.module.css";
import styles from "./expand-rows.module.css";

interface Opening {
  readonly open: boolean;
  readonly onToggle: () => void;
}

/** Which rows are open, by key, any number at once: `opened(key)` is what the row that opens takes. */
export function useOpened(first: readonly string[] = []): (key: string) => Opening {
  const [keys, setKeys] = useState(first);
  return (key) => ({
    open: keys.includes(key),
    onToggle: () => {
      setKeys((was) => (was.includes(key) ? was.filter((each) => each !== key) : [...was, key]));
    },
  });
}

/** The row and, once open, those beneath it (`children`, each an ExpandedRow): a body of the table of its own. */
export function ExpandRows({
  open,
  onToggle,
  before,
  name,
  span,
  meta,
  cells,
  children,
}: Opening & {
  /** Its cell before the name: the box that chooses those beneath it. */
  readonly before?: ReactNode;
  readonly name: ReactNode;
  /** How many of the table's columns the name stands across, where the cells after it leave some out. */
  readonly span?: number | undefined;
  /** What it is, beneath its name: a place's kind. */
  readonly meta?: ReactNode;
  /** Its other cells, under the table's columns. */
  readonly cells: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <tbody className={classes(open && styles.open)}>
      <tr className={styles.over}>
        {before}
        <th scope="row" colSpan={span}>
          <button
            type="button"
            className={classes(fold.foldName, styles.toggle)}
            aria-expanded={open}
            onClick={onToggle}
          >
            <Icon className={styles.sign} d={GLYPHS.chevron} size="sm" />
            <span>{name}</span>
          </button>
          {meta !== undefined && <span className={typeLook("secondary", styles.meta)}>{meta}</span>}
        </th>
        {cells}
      </tr>
      {open && children}
    </tbody>
  );
}

/** One of the rows beneath, on the table's own ground, its name in line with the name of the row it is under. */
export function ExpandedRow(props: {
  /** Its cell before the name: its own box. */
  readonly before?: ReactNode;
  readonly head: ReactNode;
  readonly cells: ReactNode;
}) {
  return (
    <tr className={styles.beneath}>
      {props.before}
      <th scope="row">{props.head}</th>
      {props.cells}
    </tr>
  );
}

/** What an open row in a list holds, where a screen draws it as cards of its own: it comes down from under the row. */
export const OPENS = styles.opens;

/** The same on a phone, in a ListRows: the row, and once open a list of those beneath it (`children`, each a ListRow). */
export function ExpandListRow({
  open,
  onToggle,
  title,
  meta,
  end,
  rule,
  action,
  label,
  children,
}: Opening & {
  readonly title: ReactNode;
  readonly meta: ReactNode;
  /** Its one figure. */
  readonly end?: ReactNode;
  /** Its first edge's rule: how pressing something beneath it is. */
  readonly rule?: RuleTone | undefined;
  /** The row's own buttons, beneath it and over the list it opens to. */
  readonly action?: ReactNode;
  /** The name of the list beneath, read out. */
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <>
      <ListRow
        title={title}
        meta={meta}
        end={end}
        endTone="plain"
        rule={rule}
        opened={open}
        action={action}
        onClick={onToggle}
      />
      {open && (
        <li className={styles.list}>
          <ListRows label={label}>{children}</ListRows>
        </li>
      )}
    </>
  );
}
