// A day along the hours, a row for each person down: a column for each step of the day, what fills a stretch spanning
// the steps it holds, and a start someone may take a step of its own. A line down the day marks each hour, behind the
// visits. A row's name may carry a line and how much of its day is booked; a row may warn, as the visits with nobody on
// them do; a visit wears its kind, the drive to it hatched before it; leave is a band; and a line down the day stands at
// the minute it is now. Every step is as wide as the next, so the line falls at its time in each row, whatever the row
// holds there.
//
//   <DayTimeline label="Thursday's visits" labelledBy="day-title" steps={steps} rows={rows} />

import { useEffect, useId, useRef, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { TableScroll } from "./Table.tsx";
import { typeLook } from "./type.ts";
import styles from "./day-timeline.module.css";

/**
 * How a stretch of the day reads: nothing in it, a visit, one done, one under way, one running late, a start free, or
 * the start chosen.
 */
export type TimelineLook =
  "idle" | "busy" | "done" | "underway" | "late" | "proposed" | "free" | "chosen" | "unassigned" | "leave";

/** A visit's kind, which its fill and its edge show: the dispatch board's own. */
export type TimelineKind = "consultation" | "service" | "replacement" | "fit" | "one_visit";

export interface TimelineCell {
  readonly key: string;
  /** How many of the day's steps it covers. */
  readonly span: number;
  readonly look: TimelineLook;
  readonly kind?: TimelineKind | undefined;
  /** The drive to a visit, in steps of the day, part of one counted: hatched before it, as far back as the day is clear. */
  readonly drive?: number | undefined;
  readonly children?: ReactNode;
}

export interface TimelineRow {
  readonly key: string;
  /** Who the row is: their name. */
  readonly head: ReactNode;
  /** Before the name, who they are at a glance: their initials. */
  readonly mark?: ReactNode;
  /** A line beneath the name: where they work, their visits and hours. */
  readonly meta?: ReactNode;
  /** How much of the day shown is booked, 0 to 1, as a bar beneath. */
  readonly load?: number | undefined;
  /** A row that warns, as the visits with nobody on them, pinned at the top. */
  readonly tone?: "warning" | undefined;
  readonly cells: readonly TimelineCell[];
}

const KINDS: Readonly<Record<TimelineKind, string | undefined>> = {
  consultation: styles.consultation,
  service: styles.service,
  replacement: styles.replacement,
  fit: styles.fit,
  one_visit: styles.oneVisit,
};

/** A kind's look in small, as the key draws it, for a choice or a line that names the kind. */
export function KindSwatch({ kind }: { readonly kind: TimelineKind }) {
  return <span className={classes(styles.swatch, KINDS[kind])} aria-hidden="true" />;
}

interface Step {
  readonly key: string;
  readonly label: string;
}

/** A stretch with nothing drawn over it, which the hours' lines run through. */
const isOpen = ({ look }: TimelineCell) => look === "idle" || look === "free" || look === "chosen";

interface Stretch {
  readonly from: number;
  readonly to: number;
}

/** The drives along a row, in steps from the day's first: each up to its visit, and never over the visit before. */
function drivesOf(cells: readonly TimelineCell[]): Stretch[] {
  let at = 0;
  let clearFrom = 0;
  return cells.flatMap((cell) => {
    const to = at;
    at += cell.span;
    if (isOpen(cell)) return [];
    const from = Math.max(clearFrom, to - (cell.drive ?? 0));
    clearFrom = at;
    return from < to ? [{ from, to }] : [];
  });
}

interface Placed {
  readonly cell: TimelineCell;
  /** How far across the cell the line at now stands, in percent; null where now is outside it. */
  readonly nowAt: number | null;
  /** How far across it each hour begins. */
  readonly hoursAt: readonly number[];
  /** The part of it a drive takes; null for none. */
  readonly driveAt: Stretch | null;
}

/** The row's cells, each with the lines that fall in it: an hour begins at a step that heads its column with words. */
function placed(cells: readonly TimelineCell[], steps: readonly Step[], now: number | null): Placed[] {
  const drives = drivesOf(cells);
  let at = 0;
  return cells.map((cell) => {
    const from = at;
    at += cell.span;
    const across = (step: number) => ((step - from) / cell.span) * 100;
    const drive = isOpen(cell) ? drives.find((each) => each.from < from + cell.span && each.to > from) : undefined;
    return {
      cell,
      nowAt: now !== null && now >= from && now < at ? across(now) : null,
      hoursAt: isOpen(cell)
        ? steps.slice(from, at).flatMap((step, each) => (step.label === "" ? [] : [across(from + each)]))
        : [],
      driveAt: drive
        ? { from: across(Math.max(drive.from, from)), to: across(Math.min(drive.to, from + cell.span)) }
        : null,
    };
  });
}

/** A drive, hatched, from one percent across its box to another. */
function Hatch({ className, from, to }: Stretch & { readonly className: string | undefined }) {
  const hatch = useId();
  return (
    <svg className={className} data-line="drive" aria-hidden="true" focusable="false">
      <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="3" height="6" />
      </pattern>
      <rect x={`${String(from)}%`} width={`${String(to - from)}%`} height="100%" fill={`url(#${hatch})`} />
    </svg>
  );
}

/** A drive's look in small, for the key that names it. */
export function DriveSwatch() {
  return <Hatch className={classes(styles.swatch, styles.drive)} from={0} to={100} />;
}

/** Lines down a cell, each `at` percent across it, in the way of no tap: the hours', or the minute it is now. */
function Lines({ at, of }: { readonly at: readonly number[]; readonly of: "hour" | "now" }) {
  if (at.length === 0) return null;
  return (
    <svg className={styles[of]} data-line={of} aria-hidden="true" focusable="false">
      {at.map((each) => {
        const x = `${String(each)}%`;
        return <line key={each} x1={x} x2={x} y1="0" y2="100%" />;
      })}
    </svg>
  );
}

/** The key to a day's visits: each kind's look beside its name, and the look of one nobody is on. */
export function TimelineLegend({
  label,
  kinds,
  nobody,
}: {
  readonly label: string;
  readonly kinds: readonly { readonly kind: TimelineKind; readonly name: string }[];
  readonly nobody: string;
}) {
  return (
    <ul className={typeLook("secondary", styles.legend)} aria-label={label}>
      {kinds.map(({ kind, name }) => (
        <li key={kind} className={styles.key}>
          <KindSwatch kind={kind} />
          {name}
        </li>
      ))}
      <li className={styles.key}>
        <span className={classes(styles.swatch, styles.unassigned)} aria-hidden="true" />
        {nobody}
      </li>
    </ul>
  );
}

function RowHead({ row }: { readonly row: TimelineRow }) {
  return (
    <th scope="row" className={classes(styles.head, row.tone === "warning" && styles.warning)}>
      <span className={styles.who}>
        {row.mark}
        <span className={styles.words}>
          <span className={styles.name}>{row.head}</span>
          {row.meta !== undefined && <span className={typeLook("secondary", styles.meta)}>{row.meta}</span>}
          {row.load !== undefined && (
            <progress
              className={styles.load}
              max={100}
              value={Math.round(Math.min(1, Math.max(0, row.load)) * 100)}
              aria-hidden="true"
            />
          )}
        </span>
      </span>
    </th>
  );
}

export function DayTimeline({
  label,
  labelledBy,
  steps,
  rows,
  at = null,
  now = null,
}: {
  readonly label: string;
  /** The heading the scrolling region is named by. */
  readonly labelledBy: string;
  /** Each step of the day, with the hour its column heads with; one part-way through an hour heads with none. */
  readonly steps: readonly Step[];
  readonly rows: readonly TimelineRow[];
  /** The step to bring into view along the day, as the start chosen; the chosen cell's own where none is given. */
  readonly at?: string | null;
  /** How many steps into the day it is now, part of one counted, as 5.5; null on another day, or outside its hours. */
  readonly now?: number | null;
}) {
  const table = useRef<HTMLTableElement>(null);
  const chosen =
    at ??
    rows.flatMap((row) =>
      row.cells.filter((cell) => cell.look === "chosen").map((cell) => `${row.key}:${cell.key}`),
    )[0] ??
    null;
  useEffect(() => {
    const box = table.current;
    const scroller = box?.parentElement;
    if (!box || !scroller || chosen === null) return;
    const target =
      at === null
        ? box.querySelector<HTMLElement>(`.${styles.chosen ?? "chosen"}`)
        : box.querySelector<HTMLElement>(`th[data-step="${CSS.escape(at)}"]`);
    if (!target) return;
    // Along the hours alone, past the names that stay put on the left, the step in the middle of what shows.
    const names = box.querySelector<HTMLElement>(`.${styles.head ?? "head"}`)?.offsetWidth ?? 0;
    const room = scroller.clientWidth - names;
    scroller.scrollLeft = Math.max(0, target.offsetLeft - names - (room - target.offsetWidth) / 2);
  }, [at, chosen]);
  return (
    <TableScroll labelledBy={labelledBy}>
      <table ref={table} className={typeLook("secondary", styles.timeline)} aria-label={label}>
        <colgroup>
          <col className={styles.names} />
          <col className={styles.hours} span={steps.length} />
        </colgroup>
        <thead>
          <tr>
            <td className={styles.corner} />
            {steps.map((step) => (
              <th key={step.key} scope="col" className={styles.step} data-step={step.key}>
                {step.label}
                {step.label !== "" && <Lines at={[0]} of="hour" />}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <RowHead row={row} />
              {placed(row.cells, steps, now).map(({ cell, nowAt, hoursAt, driveAt }) => (
                <td
                  key={cell.key}
                  colSpan={cell.span}
                  className={classes(styles.cell, styles[cell.look], cell.kind !== undefined && KINDS[cell.kind])}
                >
                  <Lines at={hoursAt} of="hour" />
                  {driveAt !== null && <Hatch className={styles.drive} {...driveAt} />}
                  {cell.look === "leave" ? <span className={styles.away}>{cell.children}</span> : cell.children}
                  <Lines at={nowAt === null ? [] : [nowAt]} of="now" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
