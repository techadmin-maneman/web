// A list's row on a phone, where the console's table would be too wide: what it is over who or where, on the left,
// and one figure or state on the right, with the rule a table row carries for how pressing it is. A tap opens what the
// table's row opens. Rows are never stacks of a column's name beside its value.
//
//   <ListRows label={copy.tasks}>
//     <ListRow title={task.kind} meta={task.client} end={task.due} endTone="attention" rule="attention" onClick={open} />
//   </ListRows>

import { ARROW_OUT, GLYPHS } from "@maneman/brand/icons";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { Link } from "./router.tsx";
import type { RuleTone } from "./Table.tsx";
import { strong, typeLook } from "./type.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { NEW_TAB } from "./words.ts";
import styles from "./list-row.module.css";

/** The figure or state's colour: muted unless it says something is due, late or wrong. */
export type EndTone = "muted" | "plain" | "attention" | "error";

const END_TONES: Readonly<Record<EndTone, string | undefined>> = {
  muted: styles.endMuted,
  plain: styles.endPlain,
  attention: styles.endAttention,
  error: styles.endError,
};

export function ListRows({
  label,
  inPanel = false,
  tint = false,
  className,
  children,
}: {
  /** The list's name, read out, where no heading above it names it. */
  readonly label?: string | undefined;
  /** Inside a panel, which draws the box: the list runs to its edges, and to its foot where it ends the panel. */
  readonly inPanel?: boolean;
  /** On the tint, as a suggestion or a column beside a page is: its rows light a step darker than it. */
  readonly tint?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <ul
      className={classes(styles.list, inPanel && styles.inPanel, tint && styles.tint, className)}
      aria-label={label}
      data-table={inPanel ? "" : undefined}
    >
      {children}
    </ul>
  );
}

interface ListRowProps {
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
  /** Its end is an amount or a count, set larger and in tabular figures: a day or a state is not. A plain end is one. */
  readonly endFigure?: boolean;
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
  /** With `onClick`: what the press does is on its way, said of its button, as a `Spinner` at its end shows. */
  readonly busy?: boolean;
  /** Read out in place of its words, where a figure alone would not say what it counts; holds the title. */
  readonly label?: string | undefined;
  /** The row's own action or steps, apart from what pressing the row opens: beside it at a desk, beneath it on a phone. */
  readonly action?: ReactNode;
  /** The row whose thing is open beside the list, as a chat is: on the pressed ground, and said to be current. "step",
      the one a list of steps is at, is said to be and drawn as any other. */
  readonly current?: boolean | "step";
  /** A chevron at the end, saying the row opens something here: drawn on every row that does, unless told not to. */
  readonly chevron?: boolean;
  /** With `onClick`: the row opens in place to those beneath it, and whether it has, by its chevron and aloud. */
  readonly opened?: boolean;
  /** With `onClick`: what it opens is in a tab of its own, as a document's PDF is, so its arrow points out. */
  readonly leaves?: boolean;
  /** Its title run on to as many lines as it takes, never cut short: a sentence, its links' rings drawn whole. */
  readonly wrap?: boolean;
  /** Its second line run on the same way, where its end matters as much as its start. */
  readonly metaWraps?: boolean;
  /** Its end holds the button that opens it (data-opener), as its words hold links of their own: a press anywhere else on
      the row is that button's (./row-press.ts). */
  readonly opensAtEnd?: boolean;
  /** Where it opens its thing in place: how the page finds it again, to put focus back as that thing closes. */
  readonly id?: string | undefined;
  /** Its shape while what it lists is on its way: bars for its words, unread, and nothing to press. */
  readonly waiting?: boolean;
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
  endFigure = endTone === "plain",
  rule,
  to,
  href,
  onClick,
  label,
  action,
  current = false,
  chevron,
  opened,
  leaves = false,
  download = false,
  wrap = false,
  metaWraps = false,
  opensAtEnd = false,
  disabled = false,
  busy = false,
  waiting = false,
}: ListRowProps) {
  if (waiting) return <WaitingRow marked={mark !== undefined} />;
  const arrow = (
    <Arrow
      leaves={leaves || (href !== undefined && !download)}
      said={label !== undefined}
      opened={opened}
      opens={chevron ?? (to !== undefined || (onClick !== undefined && href === undefined))}
    />
  );
  const unfolds = opened !== undefined;
  const inside = (
    <>
      {unfolds && arrow}
      {lead !== undefined && <span className={typeLook("secondary", styles.lead)}>{lead}</span>}
      {icon !== undefined && <Icon className={styles.icon} d={icon} size="lg" />}
      {mark}
      <Said {...{ title, meta, end, endTone, endFigure, wrap, metaWraps }} />
      {!unfolds && arrow}
    </>
  );
  const row = classes(
    styles.row,
    current === true && styles.current,
    rule !== undefined && styles[rule],
    opensAtEnd && styles.opens,
  );
  return (
    <li data-opens={opensAtEnd ? "" : undefined} className={lineLook(opened, action !== undefined, rule)}>
      <RowBody {...{ id, row, to, href, download, onClick, disabled, busy, label, current, opened }}>{inside}</RowBody>
      {action !== undefined && <span className={styles.action}>{action}</span>}
    </li>
  );
}

/** The look of the line round a row: one that unfolds, on the tint once open, and one with an action, on the row's rule. */
function lineLook(opened: boolean | undefined, acting: boolean, rule: RuleTone | "done" | undefined) {
  const look = classes(
    opened !== undefined && styles.unfolds,
    opened === true && styles.unfolded,
    acting && styles.acting,
    acting && rule !== undefined && styles[rule],
  );
  return look === "" ? undefined : look;
}

/** The words and what stands at their end, which drops beneath them where both have no room on one line. */
function Said(props: {
  readonly title: ReactNode;
  readonly meta: ReactNode;
  readonly end: ReactNode;
  readonly endTone: EndTone;
  readonly endFigure: boolean;
  readonly wrap: boolean;
  readonly metaWraps: boolean;
}) {
  const { title, meta, end, wrap, metaWraps } = props;
  const endLook = props.endFigure
    ? typeLook("body", classes(strong, styles.end, styles.figure))
    : typeLook("caption", styles.end);
  return (
    <span className={styles.said}>
      <span className={styles.words}>
        <span
          className={classes(typeLook("body", styles.title), wrap && styles.wraps)}
          title={typeof title === "string" && !wrap ? title : undefined}
        >
          {title}
        </span>
        {meta !== undefined && (
          <span
            className={classes(typeLook("secondary", styles.meta), metaWraps && styles.wraps)}
            title={typeof meta === "string" && !metaWraps ? meta : undefined}
          >
            {meta}
          </span>
        )}
      </span>
      {end !== undefined && <span className={classes(endLook, END_TONES[props.endTone])}>{end}</span>}
    </span>
  );
}

/** What pressing the row does: it leaves the app, unfolds in place (its arrow first), or opens something here. */
function Arrow(props: {
  readonly leaves: boolean;
  /** The row has a name of its own read out, which says where it opens. */
  readonly said: boolean;
  readonly opened: boolean | undefined;
  readonly opens: boolean;
}) {
  if (props.leaves)
    return (
      <>
        <Icon className={styles.out} d={ARROW_OUT} size="sm" />
        {!props.said && <VisuallyHidden>{`, ${NEW_TAB}`}</VisuallyHidden>}
      </>
    );
  if (props.opened !== undefined)
    return <Icon className={classes(styles.sign, props.opened && styles.signOpen)} d={GLYPHS.chevron} size="sm" />;
  return props.opens ? <Icon className={styles.chevron} d={GLYPHS.chevron} size="md" /> : null;
}

function WaitingRow({ marked }: { readonly marked: boolean }) {
  return (
    <li aria-hidden="true">
      <div className={styles.row}>
        {marked && <span className={styles.waitingMark} />}
        <span className={styles.waitingWords}>
          <span className={styles.waitingTitle} />
          <span className={styles.waitingMeta} />
        </span>
        <span className={styles.waitingEnd} />
      </div>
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
  busy,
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
  readonly busy: boolean;
  readonly label: string | undefined;
  readonly current: boolean | "step";
  readonly opened: boolean | undefined;
  readonly children: ReactNode;
}) {
  const now = current === false ? undefined : "true";
  if (to !== undefined)
    return (
      <Link className={classes(row, styles.opens)} to={to} label={label} current={current !== false && "within"}>
        {children}
      </Link>
    );
  if (href !== undefined && download)
    return (
      <a className={classes(row, styles.opens)} href={href} download aria-label={label} aria-current={now}>
        {children}
      </a>
    );
  if (href !== undefined)
    return (
      <a
        className={classes(row, styles.opens)}
        href={href}
        target="_blank"
        rel="noopener"
        aria-label={label === undefined ? undefined : `${label}, ${NEW_TAB}`}
        aria-current={now}
      >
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
        aria-busy={busy ? true : undefined}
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
