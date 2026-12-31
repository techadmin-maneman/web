// A figure for each day, side by side: a column of parts stacked from the foot up, the same width with the same gap
// between, and a line across each where the days before came to. Up to a fortnight writes each day's total over its
// column and its weekday beneath; a longer run writes a date at the start of each week, or of each few weeks. It is a
// drawing alone, never read out, so a page gives the same figures in a table beside it, and its key in a Legend.
//
//   <ColumnChart columns={[{ key: day, day, parts: [{ key: "meta", tone: "soft", value: 2400 }], was: 2000 }]}
//     written={(total, isNarrow) => (isNarrow ? thousands(total) : rupees(total))} />

import { shortWeekday } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useLayoutEffect, useRef, useState } from "react";
import { chartTone, type ChartTone } from "./chart-tone.ts";
import { classes } from "./classes.ts";
import { useIsPhone } from "./media.ts";
import { typeLook } from "./type.ts";
import styles from "./column-chart.module.css";

export interface Column {
  readonly key: string;
  /** "2026-12-16" */
  readonly day: string;
  /** From the foot up. */
  readonly parts: readonly { readonly key: string; readonly tone: ChartTone; readonly value: number }[];
  /** What the day as many days before came to, or null with none to compare. */
  readonly was: number | null;
}

const TALLEST = 160;
/** Up to this many days each has its figure and its weekday. */
const FEW = 14;
/** The room above the columns for a few days' figures, and beneath for the dates. */
const FIGURES = 28;
const LABELS = { few: 36, many: 20 };
/** A date is about this wide a letter; the first starts at its column, the rest are centred on theirs. */
const LETTER = 7;
const LABEL_GAP = 6;
const CORNER = 6;
/** Between two parts of a column. */
const APART = 2;

const totalOf = ({ parts }: Column): number => parts.reduce((sum, { value }) => sum + value, 0);

/** A day's room in the chart, in whole pixels, for as many days as fit its width: the column and the gap beside it. */
function useWidths(n: number) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState({ pitch: 12, bar: 8 });
  useLayoutEffect(() => {
    const measure = () => {
      const pitch = Math.max(2, Math.floor((box.current?.clientWidth ?? 0) / n));
      const gap = Math.max(3, Math.round(pitch * (n > FEW ? 0.34 : 0.5)));
      setW({ pitch, bar: Math.max(2, pitch - gap) });
    };
    measure();
    const seen = new ResizeObserver(measure);
    if (box.current !== null) seen.observe(box.current);
    return () => {
      seen.disconnect();
    };
  }, [n]);
  return { box, w };
}

/** Every how many days a date is written: a week, or as many weeks as keep the dates from running into each other. */
function markEvery(columns: readonly Column[], pitch: number): number {
  const longest = Math.max(0, ...columns.map(({ day }) => plainDate(day).length)) * LETTER;
  let step = 7;
  while (step * pitch + pitch / 2 < longest * 1.5 + LABEL_GAP && step < columns.length) step += 7;
  return step;
}

/** A week's date beneath the columns: the first starts at its column, one that would run off the end ends at its own. */
function DateMark(props: { i: number; x: number; middle: number; end: number; wide: number; y: number; day: string }) {
  const { i, x, middle, end, wide, y, day } = props;
  const date = plainDate(day);
  const pastEnd = i > 0 && middle + (date.length * LETTER) / 2 > wide;
  let at = middle;
  if (i === 0) at = x;
  else if (pastEnd) at = end;
  return (
    <text className={classes(styles.mark, i === 0 && styles.first, pastEnd && styles.last)} x={at} y={y}>
      {date}
    </text>
  );
}

/** A part's outline: square, or with its two top corners round where nothing stands on it. */
function outline(at: { x: number; y: number; width: number; height: number }, isTop: boolean): string {
  const { x, y, width, height } = at;
  const r = isTop ? Math.min(CORNER, width / 2, height) : 0;
  const [across, down] = [String(width - 2 * r), String(height - r)];
  const corner = (way: string) => `a${String(r)} ${String(r)} 0 0 1 ${String(r)} ${way}${String(r)}`;
  return `M${String(x)} ${String(y + height)}v-${down}${corner("-")}h${across}${corner("")}v${down}z`;
}

interface Drawn {
  readonly w: { readonly pitch: number; readonly bar: number };
  readonly few: boolean;
  readonly every: number;
  readonly wide: number;
  readonly phone: boolean;
  readonly floor: number;
  readonly tall: (n: number) => number;
  readonly written: (total: number, isNarrow: boolean) => string;
}

function Parts({ column, x, drawn }: { column: Column; x: number; drawn: Drawn }) {
  const { w, floor, tall } = drawn;
  const parts = column.parts.filter(({ value }) => tall(value) > 0);
  let foot = floor;
  return parts.map(({ key, tone, value }, at) => {
    const [bottom, high] = [foot, tall(value)];
    foot -= high;
    const height = at === 0 ? high : Math.max(1, high - APART);
    return (
      <path
        key={key}
        className={classes(styles.part, chartTone(tone))}
        d={outline({ x, y: bottom - high, width: w.bar, height }, at === parts.length - 1)}
      />
    );
  });
}

function Day({ column, i, drawn }: { column: Column; i: number; drawn: Drawn }) {
  const { w, few, every, wide, phone, floor, tall, written } = drawn;
  const { day, was } = column;
  const x = i * w.pitch + Math.floor((w.pitch - w.bar) / 2);
  const middle = i * w.pitch + w.pitch / 2;
  const top = Math.max(tall(totalOf(column)), was === null ? 0 : tall(was) + 1);
  return (
    <g>
      {few && (
        <text x={middle} y={floor - top - LABEL_GAP}>
          {written(totalOf(column), phone)}
        </text>
      )}
      <Parts column={column} x={x} drawn={drawn} />
      {was !== null && <rect className={styles.was} x={x} y={floor - tall(was) - 1} width={w.bar} height={2} />}
      {few && (
        <text x={middle} y={floor + 16}>
          <tspan className={styles.weekday}>{shortWeekday(day)}</tspan>
          <tspan {...(phone ? { x: middle, dy: 16 } : { dx: 4 })}>{Number(day.slice(8))}</tspan>
        </text>
      )}
      {!few && i % every === 0 && (
        <DateMark i={i} x={x} middle={middle} end={x + w.bar} wide={wide} y={floor + 16} day={day} />
      )}
    </g>
  );
}

export function ColumnChart(props: {
  readonly columns: readonly Column[];
  /** A day's total over its column; `isNarrow` on a phone, where seven stand side by side. */
  readonly written: (total: number, isNarrow: boolean) => string;
}) {
  const { columns, written } = props;
  const most = Math.max(1, ...columns.map((column) => Math.max(totalOf(column), column.was ?? 0)));
  const few = columns.length <= FEW;
  const phone = useIsPhone();
  const { box, w } = useWidths(columns.length);
  const floor = (few ? FIGURES : 4) + TALLEST;
  const wide = w.pitch * columns.length;
  const every = markEvery(columns, w.pitch);
  const tall = (n: number) => Math.round((n / most) * TALLEST);
  const drawn: Drawn = { w, few, every, wide, phone, floor, tall, written };
  const high = floor + (few ? LABELS.few : LABELS.many);
  return (
    <div ref={box} className={styles.chart}>
      <svg
        className={typeLook("secondary")}
        width={wide}
        height={high}
        viewBox={`0 0 ${String(wide)} ${String(high)}`}
        aria-hidden="true"
      >
        {columns.map((column, i) => (
          <Day key={column.key} column={column} i={i} drawn={drawn} />
        ))}
        <rect className={styles.floor} x={0} y={floor} width={wide} height={1} />
      </svg>
    </div>
  );
}
