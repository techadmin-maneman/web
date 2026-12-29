// A visit, wherever a day is drawn: its client's name over when and what, in its kind's colours, the whole of it one
// button or link. How it stands is said in words, which its caller works out; this part decides nothing. DayTimeline and
// DayColumn say where a block goes, and Legend is the key to the looks.
//
//   <VisitBlock look="service" size="board" title="Karan B." lines={["9:00 am · Service visit"]} label={name}
//     state={{ words: "Late", tone: "error" }} onOpen={open} />

import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "./Badge.tsx";
import { classes } from "./classes.ts";
import { Link } from "./router.tsx";
import styles from "./visit-block.module.css";

/** A visit's kind, which its fill and its bar show. */
export type VisitKind = "consultation" | "service" | "replacement" | "fit" | "one_visit";

/**
 * A kind's; one no kind was recorded for; `plain`, a line in a list, with
 * neither bar nor fill; `proposed`, where a move would take it, and `nobody`, one with nobody on it: both dashed.
 */
export type VisitLook = VisitKind | "unknown" | "plain" | "proposed" | "nobody";

export interface VisitState {
  readonly words: string;
  readonly tone: BadgeTone;
}

/** Along the hours; in a week's day; a list's line. */
export type VisitSize = "board" | "week" | "row";

const LOOKS: Readonly<Record<VisitLook, string | undefined>> = {
  consultation: styles.consultation,
  service: styles.service,
  replacement: styles.replacement,
  fit: styles.fit,
  one_visit: classes(styles.fit, styles.oneVisit),
  unknown: undefined,
  plain: styles.plain,
  proposed: styles.proposed,
  nobody: styles.nobody,
};

/** A look's colours, for a key that shows it beside its name. */
export const visitLook = (look: VisitLook, className?: string): string =>
  classes(styles.colours, LOOKS[look], className);

/** The longest word a half hour's width holds, in letters. */
const NARROW_WORD = 5;

/** The state in a half hour's width: words with no pill, where they fit; else the block's name alone says it. */
function NarrowState({ words, tone }: VisitState) {
  if (words.split(" ").some((word) => word.length > NARROW_WORD)) return null;
  return <span className={classes(styles.stateWords, styles[tone])}>{words}</span>;
}

/** A line's words, "9:00 am · Demo": the dot goes where the second part falls beneath the first. */
function Dotted({ line }: { readonly line: string }) {
  return (
    <span className={styles.dotted}>
      {line.split(/\s·\s/).map((part, at) => (
        <span key={part}>
          {at > 0 && <span className={styles.dot}> · </span>}
          {part}
        </span>
      ))}
    </span>
  );
}

interface Props {
  readonly look: VisitLook;
  readonly size: VisitSize;
  /** Over, and set back. */
  readonly done?: boolean;
  /** One half hour wide: the name is cut on its line, and the state is words with no pill. */
  readonly narrow?: boolean;
  readonly title: ReactNode;
  /** Beside the name, or beneath it where the two do not fit. */
  readonly time?: ReactNode;
  readonly lines?: readonly ReactNode[];
  readonly state?: VisitState | null | undefined;
  /** What it is read out as, and shows to a pointer resting on it; its own words where none is given. */
  readonly label?: string | undefined;
  /** One a search found: ringed. */
  readonly marked?: boolean;
  /** The page it opens. */
  readonly to?: string | undefined;
  /** What it opens in place of a page, given the block pressed, which the keyboard goes back to. */
  readonly onOpen?: ((from: HTMLElement) => void) | undefined;
  /** What its screen finds it by. */
  readonly data?: Readonly<Record<`data-${string}`, string | undefined>>;
}

export function VisitBlock(props: Props) {
  const { look, size, done = false, narrow = false, title, time, lines = [], state, label, marked = false } = props;
  const stands = state ?? null;
  const pill = stands !== null && !narrow && (
    <Badge small tone={stands.tone} className={styles.pill}>
      {stands.words}
    </Badge>
  );
  const words = (
    <>
      <span className={styles.head}>
        <span className={styles.title} data-cut-end="">
          {title}
        </span>
        {time !== undefined && <span className={styles.time}>{time}</span>}
        {size === "board" && pill}
      </span>
      {lines.map((line, at) => (
        <span key={at} className={styles.line}>
          {typeof line === "string" && line.includes("·") ? <Dotted line={line} /> : line}
        </span>
      ))}
      {size !== "board" && pill}
      {stands !== null && narrow && <NarrowState {...stands} />}
    </>
  );
  // One that is over is set back alike whatever its kind: a kind's own words and ring would not be seen on that fill.
  const className = visitLook(
    done ? "unknown" : look,
    classes(styles.block, styles[size], done && styles.over, narrow && styles.narrow, marked && styles.marked),
  );
  if (props.to !== undefined)
    return (
      <Link className={className} to={props.to} label={label} title={label}>
        {words}
      </Link>
    );
  const { onOpen } = props;
  if (onOpen === undefined) return <span className={className}>{words}</span>;
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={label}
      {...props.data}
      onClick={(event) => {
        onOpen(event.currentTarget);
      }}
    >
      {words}
    </button>
  );
}
