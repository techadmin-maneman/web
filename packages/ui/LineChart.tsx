// A figure as it went, a point for each week or day, out of a hundred: a line through them, the last written beside its
// point, a level it should not fall under, and the moments something changed. Drawn at its own size however wide the
// page, so its words are never scaled; read aloud as a list of its points.

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import { hiddenLook } from "./VisuallyHidden.tsx";
import styles from "./line-chart.module.css";

export interface LinePoint {
  readonly key: string;
  /** Beneath it: "14 Dec". */
  readonly label: string;
  /** Under that, how many it is of: "38 calls", and "38" where there is no room. */
  readonly of: string;
  readonly ofShort: string;
  /** Null where there is none, which leaves a gap in the line. */
  readonly value: number | null;
}

export interface LineMark {
  readonly key: string;
  /** Where it falls among the points, counted from nought: 2.5 is halfway from the third to the fourth. */
  readonly at: number;
  readonly label: string;
  /** Its words where there is less room. */
  readonly short: string;
}

const [STEP, LETTER] = [25, 6.4];
const [LEFT, EDGE] = [34, 14];
/** Each has a line to itself, over all that is drawn: the low level's name, then the marks' words, then the scale. */
const [LOW_NAME, MARK_WORDS, TOP] = [12, 32, 62];
/** How tall it is, and the room kept past its last point, with room and without. */
const [WIDE, NARROW] = [
  { tall: 152, past: 60 },
  { tall: 108, past: 23 },
] as const;
/** Below this many pixels from one point to the next, every other name is left out and the short words are used. */
const ROOMY = 70;

function useWidth(box: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      setWidth(box.current?.clientWidth ?? 0);
    };
    measure();
    const seen = new ResizeObserver(measure);
    if (box.current !== null) seen.observe(box.current);
    return () => {
      seen.disconnect();
    };
  }, [box]);
  return width;
}

interface Drawn {
  readonly x: (at: number) => number;
  readonly y: (value: number) => number;
  readonly right: number;
  /** Where the scale ends. */
  readonly foot: number;
  readonly roomy: boolean;
}

/** The line, begun again after each gap. */
function pathOf(points: readonly LinePoint[], { x, y }: Drawn): string {
  return points
    .map(({ value }, nth) => {
      if (value === null) return "";
      const isOn = nth > 0 && points[nth - 1]?.value !== null;
      return `${isOn ? "L" : "M"}${String(x(nth))} ${String(y(value))}`;
    })
    .join("");
}

/** Each moment, its words beside it where they do not run into the last one's. */
function Marks({ marks, drawn }: { readonly marks: readonly LineMark[]; readonly drawn: Drawn }) {
  const { x, right, foot, roomy } = drawn;
  let taken = 0;
  return marks.map(({ key, at, label, short }) => {
    const words = roomy ? label : short;
    const line = Math.min(x(at), right);
    const wide = words.length * LETTER;
    const start = line + LETTER + wide <= right ? line + LETTER : line - LETTER - wide;
    const isRead = start >= taken;
    if (isRead) taken = start + wide + LETTER;
    return (
      <g key={key}>
        <line className={styles.mark} x1={line} x2={line} y1={MARK_WORDS + 8} y2={foot} />
        {isRead && (
          <text
            className={start > line ? undefined : styles.end}
            x={start > line ? start : line - LETTER}
            y={MARK_WORDS}
          >
            {words}
          </text>
        )}
      </g>
    );
  });
}

function Names({ points, drawn }: { readonly points: readonly LinePoint[]; readonly drawn: Drawn }) {
  const { x, foot, roomy } = drawn;
  return points.map(({ key, label, of, ofShort }, nth) => (
    <g key={key} className={styles.names}>
      {(roomy || (points.length - 1 - nth) % 2 === 0) && (
        <text x={x(nth)} y={foot + 20}>
          {label}
        </text>
      )}
      <text x={x(nth)} y={foot + 37}>
        {roomy ? of : ofShort}
      </text>
    </g>
  ));
}

export function LineChart({
  label,
  points,
  marks,
  low,
}: {
  readonly label: string;
  readonly points: readonly LinePoint[];
  readonly marks: readonly LineMark[];
  /** The level it should not fall under, and what it is called. */
  readonly low: { readonly value: number; readonly label: string };
}) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const values = points.flatMap(({ value }) => (value === null ? [] : [value]));
  // Half the scale is enough for most, and is let down for a figure or a level beneath it.
  const floor = Math.min(50, Math.floor(Math.min(low.value, ...values) / STEP) * STEP);
  const pitchOf = ({ past }: { readonly past: number }) =>
    (width - past - LEFT - EDGE) / Math.max(points.length - 1, 1);
  const roomy = pitchOf(WIDE) >= ROOMY;
  const size = roomy ? WIDE : NARROW;
  const pitch = pitchOf(size);
  const y = (value: number) => TOP + ((100 - value) / (100 - floor)) * size.tall;
  const drawn: Drawn = { x: (at) => LEFT + EDGE + at * pitch, y, right: width, foot: TOP + size.tall, roomy };
  const levels = Array.from({ length: (100 - floor) / STEP + 1 }, (_, nth) => 100 - nth * STEP);
  const last = points.findLastIndex(({ value }) => value !== null);
  return (
    <figure className={styles.chart} aria-label={label}>
      <ul className={hiddenLook}>
        {points.map(({ key, label: name, of, value }) => (
          <li key={key}>{`${name}: ${value === null ? "" : `${String(value)}, `}${of}`}</li>
        ))}
      </ul>
      <div ref={box} className={typeLook("caption", styles.box)}>
        {width > 0 && (
          <svg width={width} height={drawn.foot + 44} aria-hidden="true">
            {levels.map((level) => (
              <g key={level}>
                <line className={styles.level} x1={LEFT} x2={width} y1={y(level)} y2={y(level)} />
                <text className={styles.scale} x={LEFT - 8} y={y(level) + 4}>
                  {level}
                </text>
              </g>
            ))}
            <line className={styles.low} x1={LEFT} x2={width} y1={y(low.value)} y2={y(low.value)} />
            <line className={styles.low} x1={LEFT} x2={LEFT + 20} y1={LOW_NAME - 4} y2={LOW_NAME - 4} />
            <text className={styles.lowName} x={LEFT + 26} y={LOW_NAME}>
              {low.label}
            </text>
            <Marks marks={marks} drawn={drawn} />
            <path className={styles.line} d={pathOf(points, drawn)} />
            {points.map(
              ({ key, value }, nth) =>
                value !== null && <circle key={key} className={styles.point} cx={drawn.x(nth)} cy={y(value)} r={5} />,
            )}
            {last >= 0 && (
              <text
                className={typeLook("card", classes(styles.last, last === points.length - 1 && !roomy && styles.end))}
                x={last === points.length - 1 && !roomy ? width : drawn.x(last) + 10}
                y={y(points[last]?.value ?? 0) - 8}
              >
                {points[last]?.value}
              </text>
            )}
            <Names points={points} drawn={drawn} />
          </svg>
        )}
      </div>
    </figure>
  );
}
