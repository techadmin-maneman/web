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

/** Neither is given for a row with nothing beneath it, which keeps the sign's room and has no button. */
interface MayOpen {
  readonly open?: boolean | undefined;
  readonly onToggle?: (() => void) | undefined;
}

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

/** A row's name, the button that opens it where something is beneath it. */
function Name(props: {
  readonly open: boolean;
  readonly onToggle: (() => void) | undefined;
  readonly name: ReactNode;
}) {
  const { open, onToggle, name } = props;
  if (onToggle === undefined) return <span className={styles.still}>{name}</span>;
  return (
    <button type="button" className={classes(fold.foldName, styles.toggle)} aria-expanded={open} onClick={onToggle}>
      <Icon className={classes(styles.sign, open && styles.turned)} d={GLYPHS.chevron} size="sm" />
      <span>{name}</span>
    </button>
  );
}

/** The row and, once open, those beneath it (`children`, each an ExpandedRow): a body of the table of its own. */
export function ExpandRows({
  open = false,
  onToggle,
  before,
  name,
  span,
  meta,
  cells,
  children,
}: MayOpen & {
  /** Its cell before the name: the box that chooses those beneath it. */
  readonly before?: ReactNode;
  readonly name: ReactNode;
  /** How many of the table's columns the name stands across, where the cells after it leave some out. */
  readonly span?: number | undefined;
  /** What it is, beneath its name: a place's kind. */
  readonly meta?: ReactNode;
  /** Its other cells, under the table's columns. */
  readonly cells: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <tbody className={classes(open && styles.open)}>
      <tr className={styles.over}>
        {before}
        <th scope="row" colSpan={span}>
          <Name open={open} onToggle={onToggle} name={name} />
          {meta !== undefined && <span className={typeLook("secondary", styles.meta)}>{meta}</span>}
        </th>
        {cells}
      </tr>
      {open && children}
    </tbody>
  );
}

/**
 * One of the rows beneath, on the table's own ground, its name in line with the name of the row it is under. One that
 * opens in its turn, or stands among those that do, says its `level`; the rows it opens to follow it, a level on.
 */
export function ExpandedRow(
  props: MayOpen & {
    /** Its cell before the name: its own box. */
    readonly before?: ReactNode;
    readonly head: ReactNode;
    /** What it is, beneath its name. */
    readonly meta?: ReactNode;
    readonly level?: 1 | 2;
    readonly cells: ReactNode;
  },
) {
  const { open = false, onToggle, head, meta, level } = props;
  return (
    <tr className={classes(styles.beneath, level === 1 && styles.first, level === 2 && styles.second)}>
      {props.before}
      <th scope="row">
        {level === undefined ? head : <Name open={open} onToggle={onToggle} name={head} />}
        {meta !== undefined && (
          <span className={typeLook("secondary", level === undefined ? undefined : styles.meta)}>{meta}</span>
        )}
      </th>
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
