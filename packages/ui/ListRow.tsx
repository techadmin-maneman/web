// A list's row on a phone, where the console's table would be too wide: what it is over who or where, on the left,
// and one figure or state on the right, with the rule a table row carries for how pressing it is. A tap opens what the
// table's row opens. Rows are never stacks of a column's name beside its value.
//
//   <ListRows label={copy.tasks}>
//     <ListRow title={task.kind} meta={task.client} end={task.due} endTone="warning" rule="warning" onClick={open} />
//   </ListRows>

import { GLYPHS } from "@maneman/brand/icons";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { Link } from "./router.tsx";
import type { RuleTone } from "./Table.tsx";
import { typeLook } from "./type.ts";
import styles from "./list-row.module.css";

/** The figure or state's colour: muted unless it says something is due, late or wrong. */
export type EndTone = "muted" | "plain" | "attention" | "warning" | "error";

const END_TONES: Readonly<Record<EndTone, string | undefined>> = {
  muted: styles.endMuted,
  plain: styles.endPlain,
  attention: styles.endAttention,
  warning: styles.endWarning,
  error: styles.endError,
};

export function ListRows({
  label,
  inPanel = false,
  className,
  children,
}: {
  /** The list's name, read out, where no heading above it names it. */
  readonly label?: string | undefined;
  /** Inside a panel, which draws the box: the list runs to its edges, and to its foot where it ends the panel. */
  readonly inPanel?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <ul
      className={classes(styles.list, inPanel && styles.inPanel, className)}
      aria-label={label}
      data-table={inPanel ? "" : undefined}
    >
      {children}
    </ul>
  );
}

export function ListRow({
  id,
  lead,
  icon,
  mark,
  title,
  meta,
  end,
  endTone = "muted",
  rule,
  to,
  href,
  onClick,
  label,
  action,
  current = false,
  chevron = false,
  opened,
  download = false,
  wrap = false,
  disabled = false,
}: {
  /** Before the words, in a column of its own down the list: a time, or what the row is. */
  readonly lead?: ReactNode;
  /** An icon before the words, from @maneman/brand/icons: what the row is, as the client app's rows draw it. */
  readonly icon?: string | undefined;
  /** Before the words at its own size, as a person's initials (./Initials.tsx). */
  readonly mark?: ReactNode;
  readonly title: ReactNode;
  readonly meta?: ReactNode;
  /** One figure or state: a time, an amount, a Badge. */
  readonly end?: ReactNode;
  readonly endTone?: EndTone;
  /** Its first edge's rule: how pressing it is, or, `done`, that its thing is done with. */
  readonly rule?: RuleTone | "done" | undefined;
  /** The page the row opens. */
  readonly to?: string | undefined;
  /** A page elsewhere the row opens, as WhatsApp, in a new tab. */
  readonly href?: string | undefined;
  /** With `href`: a file the row downloads in place, as a data export, rather than a page in a new tab. */
  readonly download?: boolean;
  /** What the row opens in place, as a drawer. */
  readonly onClick?: (() => void) | undefined;
  /** With `onClick`: held while something beside it is on its way, as a save. */
  readonly disabled?: boolean;
  /** Read out in place of its words, where a figure alone would not say what it counts; holds the title. */
  readonly label?: string | undefined;
  /** The row's own action or steps, apart from what pressing the row opens: beside it at a desk, beneath it on a phone. */
  readonly action?: ReactNode;
  /** The row whose thing is open beside the list, as a chat is: raised, ruled in the ink, and said to be current. */
  readonly current?: boolean;
  /** A chevron at the end, saying the row opens a page of its own. */
  readonly chevron?: boolean;
  /** With `onClick`: the row opens in place to those beneath it, and whether it has, by its chevron and aloud. */
  readonly opened?: boolean;
  /** Its title run on to as many lines as it takes, never cut short: a sentence, its links' rings drawn whole. */
  readonly wrap?: boolean;
  /** Where it opens its thing in place: how the page finds it again, to put focus back as that thing closes. */
  readonly id?: string | undefined;
}) {
  const inside = (
    <>
      {lead !== undefined && <span className={typeLook("secondary", styles.lead)}>{lead}</span>}
      {icon !== undefined && <Icon className={styles.icon} d={icon} size="lg" />}
      {mark}
      <span className={styles.words}>
        <span
          className={classes(typeLook("body", styles.title), wrap && styles.titleWraps)}
          title={typeof title === "string" && !wrap ? title : undefined}
        >
          {title}
        </span>
        {meta !== undefined && (
          <span className={typeLook("secondary", styles.meta)} title={typeof meta === "string" ? meta : undefined}>
            {meta}
          </span>
        )}
      </span>
      {end !== undefined && <span className={classes(typeLook("caption", styles.end), END_TONES[endTone])}>{end}</span>}
      {chevron && <Icon className={styles.chevron} d={GLYPHS.chevron} size="sm" />}
      {opened !== undefined && (
        <Icon className={classes(styles.sign, opened && styles.signOpen)} d={GLYPHS.chevron} size="sm" />
      )}
    </>
  );
  const row = classes(styles.row, current && styles.current, rule !== undefined && styles[rule]);
  return (
    <li className={action === undefined ? undefined : classes(styles.acting, rule !== undefined && styles[rule])}>
      <RowBody {...{ id, row, to, href, download, onClick, disabled, label, current, opened }}>{inside}</RowBody>
      {action !== undefined && <span className={styles.action}>{action}</span>}
    </li>
  );
}

/** The row itself: the page it opens, the drawer it opens in place, or words alone. */
function RowBody({
  id,
  row,
  to,
  href,
  download,
  onClick,
  disabled,
  label,
  current,
  opened,
  children,
}: {
  readonly id: string | undefined;
  readonly row: string;
  readonly to: string | undefined;
  readonly href: string | undefined;
  readonly download: boolean;
  readonly onClick: (() => void) | undefined;
  readonly disabled: boolean;
  readonly label: string | undefined;
  readonly current: boolean;
  readonly opened: boolean | undefined;
  readonly children: ReactNode;
}) {
  const now = current ? "true" : undefined;
  if (to !== undefined)
    return (
      <Link className={classes(row, styles.opens)} to={to} label={label}>
        {children}
      </Link>
    );
  if (href !== undefined && download)
    return (
      <a className={classes(row, styles.opens)} href={href} download aria-label={label}>
        {children}
      </a>
    );
  if (href !== undefined)
    return (
      <a className={classes(row, styles.opens)} href={href} target="_blank" rel="noopener" aria-label={label}>
        {children}
      </a>
    );
  if (onClick !== undefined)
    return (
      <button
        type="button"
        id={id}
        className={classes(row, styles.opens)}
        aria-label={label}
        aria-current={now}
        aria-expanded={opened}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </button>
    );
  return (
    <div className={row} aria-current={now}>
      {children}
    </div>
  );
}

/** One row's words, as `ListRow` takes them, and the key it is drawn by. */
export type ViewRow = Parameters<typeof ListRow>[0] & { readonly key: string };

/**
 * A table's rows as a phone's list, drawn from the same rows the desk's table draws, sorted and narrowed alike: each
 * row's name over a line of what matters, one figure or state at its end, a tap opening what the table's row opens.
 */
export function ViewRows<Row>(props: {
  readonly rows: readonly Row[];
  /** The list's name, read out, where no heading above it names it. */
  readonly label?: string | undefined;
  readonly row: (each: Row) => ViewRow;
}) {
  return (
    <ListRows label={props.label} inPanel>
      {props.rows.map((each) => {
        const { key, ...row } = props.row(each);
        return <ListRow key={key} {...row} />;
      })}
    </ListRows>
  );
}
