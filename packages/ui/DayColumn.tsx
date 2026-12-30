// A day down the hours, for the technician's Schedule (docs/prompts/tech-redesign.md, "Schedule"): a line at each hour
// with its time, each visit a block as long as it lasts, the drive before it hatched, and a line at the minute it is
// now. A row of the table for every five minutes, so a block is as tall as its length and nothing is placed by hand,
// as in DayTimeline. A block too short for a finger or its words has more rows, which stand for no time, so the hours
// keep in step with what is beside them. A visit that would start inside the block before starts where that one ends and
// says its own time, and none goes undrawn. DayTimeline draws a day along the hours, a row for each person, on
// the console; this draws one person's day down the hours, on a phone.
//
//   <DayColumn label="Thursday's visits" from={8 * 60} to={20 * 60} hour={clockOf} blocks={blocks} now={null} />

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Link } from "./router.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./day-column.module.css";

/** The minutes a row of the column stands for. */
export const DAY_STEP = 5;

export interface DayBlock {
  readonly key: string;
  /** Minutes after midnight it starts at, and how many it lasts. */
  readonly start: number;
  readonly minutes: number;
  /** A visit still to do, one done with, or the drive before one. */
  readonly look: "visit" | "done" | "drive";
  readonly title: ReactNode;
  readonly meta?: ReactNode;
  /** Where the block opens; a drive opens nothing. */
  readonly to?: string | undefined;
}

/** A block, or the free time between two, from its first minute to its last. */
interface Stretch {
  readonly key: string;
  readonly from: number;
  readonly to: number;
  readonly block: DayBlock | null;
  /** Drawn later than it starts, under the block it starts inside. */
  readonly late: boolean;
}

interface Cell extends Stretch {
  /** How many rows it takes, those that stand for no time counted. */
  readonly rows: number;
  /** It is now as the cell starts. */
  readonly atNow: boolean;
  /** How many minutes into the block it is now, where now falls inside it; null otherwise. */
  readonly nowWithin: number | null;
}

const onStep = (minute: number) => Math.round(minute / DAY_STEP) * DAY_STEP;

/** The rows a finger needs, and those a long name and its line do, at large text on a narrow phone. */
const PRESS_ROWS = 10;
const WORDS_ROWS = 16;

/** The least rows a block takes: a visit of an hour has room for its words, but for one that says its time too. */
const leastRows = (block: DayBlock, late: boolean): number =>
  block.look !== "drive" && (late || block.minutes < 60) ? WORDS_ROWS : PRESS_ROWS;

/**
 * The minute a block takes its turn at: a visit's start, and for a drive the start of the visit it leads to, since a
 * drive longer than the time since the visit before would start ahead of that one.
 */
const turnOf = (block: DayBlock): number => (block.look === "drive" ? block.start + block.minutes : block.start);

/**
 * The day in stretches, free time or block, each block clipped to the hours and to the end of the one before it. One
 * with no time left of its own starts and ends where that one ends.
 */
function stretchesOf(from: number, to: number, blocks: readonly DayBlock[]): Stretch[] {
  const stretches: Stretch[] = [];
  const free = (start: number, end: number) => {
    if (end <= start) return;
    stretches.push({ key: `gap-${String(start)}`, from: start, to: end, block: null, late: false });
  };
  let at = from;
  for (const block of [...blocks].sort((one, other) => turnOf(one) - turnOf(other))) {
    const start = Math.min(to, Math.max(at, onStep(block.start)));
    const end = Math.max(start, Math.min(to, onStep(block.start + block.minutes)));
    free(at, start);
    const late = block.look !== "drive" && start > onStep(block.start);
    stretches.push({ key: block.key, from: start, to: end, block, late });
    at = end;
  }
  free(at, to);
  return stretches;
}

/**
 * Free time cut where it crosses an hour, so its line shows, and where it is now, so the now-line does. A block is
 * never cut: the now-line crosses it over its words, as the design draws it, so its words and its link stay whole.
 */
function cellsOf(from: number, to: number, blocks: readonly DayBlock[], now: number | null): Cell[] {
  const nowAt = now === null || now <= from || now >= to ? null : onStep(now);
  return stretchesOf(from, to, blocks).flatMap((stretch): Cell[] => {
    const { block } = stretch;
    const nowInside = nowAt !== null && nowAt > stretch.from && nowAt < stretch.to;
    if (block !== null) {
      const length = (stretch.to - stretch.from) / DAY_STEP;
      return [
        {
          ...stretch,
          rows: Math.max(length, leastRows(block, stretch.late)),
          atNow: length > 0 && stretch.from === nowAt,
          nowWithin: nowInside ? nowAt - stretch.from : null,
        },
      ];
    }
    const cuts = new Set<number>();
    for (let hour = Math.ceil((stretch.from + 1) / 60) * 60; hour < stretch.to; hour += 60) cuts.add(hour);
    if (nowInside) cuts.add(nowAt);
    const edges = [stretch.from, ...[...cuts].sort((one, other) => one - other), stretch.to];
    return edges.slice(0, -1).map((edge, index) => {
      const end = edges[index + 1] ?? stretch.to;
      return {
        ...stretch,
        key: index === 0 ? stretch.key : `${stretch.key}/${String(edge)}`,
        from: edge,
        to: end,
        rows: (end - edge) / DAY_STEP,
        atNow: edge === nowAt,
        nowWithin: null,
      };
    });
  });
}

/** A row of the table: the hour it stands in, the minute it stands for, or null for one that stands for none. */
interface Row {
  readonly key: string;
  readonly hour: number;
  readonly minute: number | null;
  /** The cell that starts at it. */
  readonly cell: Cell | null;
}

/** The table's rows: a block's added ones follow its last minute, in the hour that minute is in. */
function rowsOf(from: number, cells: readonly Cell[]): Row[] {
  let hour = from;
  return cells.flatMap((cell) =>
    Array.from({ length: cell.rows }, (_, index): Row => {
      const at = cell.from + index * DAY_STEP;
      const minute = at < cell.to ? at : null;
      if (minute !== null) hour = Math.floor(minute / 60) * 60;
      return { key: `${cell.key}/${String(index)}`, hour, minute, cell: index === 0 ? cell : null };
    }),
  );
}

const LOOKS: Readonly<Record<DayBlock["look"], string | undefined>> = {
  visit: styles.visit,
  done: styles.done,
  drive: styles.drive,
};

/** A block's words; `starts`, for a visit drawn later than it starts, is the time it does. */
function Words({ block, starts }: { readonly block: DayBlock; readonly starts: string | null }) {
  const meta = starts === null || block.meta === undefined ? (starts ?? block.meta) : [starts, " · ", block.meta];
  const words = (
    <>
      <span className={typeLook("caption", classes(block.look !== "drive" && strong, styles.title))}>
        {block.title}
      </span>
      {meta !== undefined && <span className={typeLook("caption", styles.meta)}>{meta}</span>}
    </>
  );
  return block.to === undefined ? (
    <span className={styles.words}>{words}</span>
  ) : (
    <Link className={styles.words} to={block.to}>
      {words}
    </Link>
  );
}

/**
 * The now-line across a block it falls inside, `at` minutes down its `rows`, drawn over the block's words and in the
 * way of no tap. A minute is a pixel down the column, so the drawing's units down are its minutes; its dot sits at the
 * hours, as the now-line's does outside a block.
 */
function NowMark({ rows, at }: { readonly rows: number; readonly at: number }) {
  return (
    <svg
      className={styles.nowMark}
      viewBox={`0 0 1 ${String(rows * DAY_STEP)}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <line className={styles.nowLine} x1={0} x2={1} y1={at} y2={at} />
      <line className={styles.nowDot} x1={0} x2={0} y1={at} y2={at} />
    </svg>
  );
}

export function DayColumn({
  label,
  from,
  to,
  hour,
  blocks,
  now = null,
  nowLabel,
}: {
  /** What a screen reader hears the day as. */
  readonly label: string;
  /** The first and last hour shown, as minutes after midnight; each a whole hour. */
  readonly from: number;
  readonly to: number;
  /** An hour's words, by its minutes after midnight: "8:00 am". */
  readonly hour: (minute: number) => string;
  readonly blocks: readonly DayBlock[];
  /** The minute it is now, on today; null on another day. */
  readonly now?: number | null;
  /** What a screen reader hears at the now-line. */
  readonly nowLabel?: string | undefined;
}) {
  const rows = rowsOf(from, cellsOf(from, to, blocks, now));
  return (
    <table className={styles.column} aria-label={label}>
      <tbody>
        {rows.map(({ key, hour: within, minute, cell }, index) => (
          <tr key={key} className={styles.step}>
            {within !== rows[index - 1]?.hour && (
              <th
                scope="row"
                className={typeLook("caption", styles.hour)}
                rowSpan={rows.filter((row) => row.hour === within).length}
              >
                <span className={styles.hourWords}>{hour(within)}</span>
              </th>
            )}
            {cell !== null && (
              <td
                className={classes(
                  styles.cell,
                  minute !== null && minute % 60 === 0 && styles.onHour,
                  cell.block !== null && LOOKS[cell.block.look],
                  cell.atNow && styles.now,
                )}
                rowSpan={cell.rows}
              >
                {cell.block !== null && <Words block={cell.block} starts={cell.late ? hour(cell.block.start) : null} />}
                {cell.nowWithin !== null && <NowMark rows={cell.rows} at={cell.nowWithin} />}
                {(cell.atNow || cell.nowWithin !== null) && nowLabel !== undefined && (
                  <VisuallyHidden>{nowLabel}</VisuallyHidden>
                )}
              </td>
            )}
          </tr>
        ))}
        {/* The last hour's line and time, closing the day. */}
        <tr className={styles.end}>
          <th scope="row" className={typeLook("caption", styles.hour)}>
            <span className={styles.hourWords}>{hour(to)}</span>
          </th>
          <td className={classes(styles.cell, styles.onHour)} />
        </tr>
      </tbody>
    </table>
  );
}
