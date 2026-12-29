// The board's day along the hours (./DispatchScreen.tsx), which it opens on: the visits nobody is on, pinned at the top;
// then each technician's, in their kind's look with the drive to each before it, a drive longer than the gap called out,
// beside how full their day is, a day off as a band; a line at the minute it is now. A visit opens its drawer. While a job
// is in hand, each start it could take is a plus beneath its hour that places it there (../lib/day-cells.ts).

import { inTraining } from "@rules/policy/training.ts";
import { kindOfBlock, lookOf, ofKind, type BoardKind } from "./kinds.ts";
import { DayTimeline, type TimelineCell, type TimelineNow, type TimelineRow } from "@maneman/ui/DayTimeline";
import { Button } from "@maneman/ui/Button";
import { VisitBlock } from "@maneman/ui/VisitBlock";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { clockOf, indiaDate } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import type { Block, Board, BoardRow, Unassigned } from "../api.ts";
import { dispatch, tasks } from "../content.ts";
import { cellsOf, hourLabel, minuteOfDay, stepsOf } from "../lib/day-cells.ts";
import { nameOf, standOf, type Job, type Target } from "./job.ts";
import type { InHand } from "./MoveBar.tsx";
import styles from "./dispatch.module.css";
import { Initials } from "@maneman/ui/Initials";
import { BoardKey } from "./Grid.tsx";
import { Icon } from "@maneman/ui/Icon";
import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { NoValue } from "@maneman/ui/NoValue";
import { plainDay } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

const copy = dispatch.day;
const { tight } = dispatch.routes;

/** How long a step of the day is, in minutes (../lib/day-cells.ts). */
const STEP_MINUTES = 30;

type Start = NonNullable<ReturnType<InHand["startsAt"]>>[number];

interface Visit {
  readonly from: number;
  readonly to: number;
  readonly block: Block;
  /** The minutes since the visit before it ends; none for the day's first, or where that visit is over already. */
  readonly gap?: number | undefined;
  /** For a visit drawn where a proposed move would take it: whose it is now, and its day, which its drawer opens on. */
  readonly ghostOf?: { readonly technician: BoardRow; readonly date: string };
}

/** Whether the technician has still to get there. */
const isAhead = ({ status, begun }: Block): boolean =>
  begun === null && (status === "scheduled" || status === "dispatched");

/** Whether it is over, done or not, so the technician has left whenever it was booked to end. */
const isOver = ({ status, begun }: Block): boolean =>
  status === "completed" || status === "terminated" || begun === "closed";

/** Where the technician last got to that day: the latest visit they arrived at, started or closed. */
function lastAt(blocks: readonly Block[], now: number): string | null {
  const begun = blocks.filter((block) => block.begun !== null).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const [latest] = begun;
  const stands = latest === undefined ? null : standOf(latest, now);
  if (latest === undefined || stands === null || stands.key === "late" || stands.key === "move_asked") return null;
  return copy.at[stands.key](latest.client);
}

interface Props {
  readonly board: Board;
  readonly rows: readonly BoardRow[];
  /** The kind of visit drawn; the day's hours and each technician's figures count every kind. */
  readonly kind: BoardKind;
  readonly date: string;
  readonly inHand: InHand | null;
  readonly now: number;
  readonly onOpen: (job: Job, from: HTMLElement) => void;
  readonly onLand: (to: Target) => void;
}

/** What a technician with nothing booked takes nothing for all day, said across their row: training, or leave. */
function offDay(board: Board, row: BoardRow, date: string): string | null {
  if (inTraining(row.training_until, date)) return dispatch.board.training;
  const away = board.leave.some(
    (leave) =>
      leave.technician_id === row.technician_id && leave.from <= date && date <= leave.to && leave.from_time === null,
  );
  return away ? dispatch.board.away : null;
}

function rowCells(props: Props, row: BoardRow, steps: readonly number[], visits: readonly Visit[]): TimelineCell[] {
  const starts = (props.inHand?.startsAt(row.technician_id, props.date) ?? []).map((start: Start) => ({
    ...start,
    at: minuteOfDay(start.starts_at),
  }));
  return cellsOf(steps, visits, starts).map((cell): TimelineCell => {
    const key = `${row.technician_id}/${String(cell.from)}`;
    if (cell.kind === "idle") return { key, span: cell.span, look: "idle" };
    if (cell.kind === "free") {
      const to = { technician: row, date: props.date, window: cell.free.window, start: cell.free.starts_at };
      return {
        key,
        span: 1,
        look: "free",
        children: (
          <Button
            variant="secondary"
            size="small"
            inRow
            icon={VERBS.add}
            onClick={() => {
              props.onLand(to);
            }}
          >
            {copy.placeLabel(clockOf(cell.free.starts_at), row.name)}
          </Button>
        ),
      };
    }
    const visits = [cell.busy, ...cell.within];
    const drive = driveTo(cell.busy);
    return {
      key,
      span: cell.span,
      look: "visits",
      drive: drive === null ? undefined : drive / STEP_MINUTES,
      children: visits.map((visit) => (
        <DayVisit
          key={`${visit.block.appointment_id}${visit.ghostOf === undefined ? "" : "/proposed"}`}
          visit={visit}
          row={row}
          narrow={cell.span === 1}
          board={props}
        />
      )),
    };
  });
}

/** One visit on the day: its time and kind over its drive, and how it stands; or where a move would take it. */
function DayVisit(props: {
  readonly visit: Visit;
  readonly row: BoardRow;
  readonly narrow: boolean;
  readonly board: Props;
}) {
  const { row, narrow, board } = props;
  const { block, gap, ghostOf } = props.visit;
  const job = {
    kind: "block",
    block,
    technician: ghostOf?.technician ?? row,
    date: ghostOf?.date ?? board.date,
  } as const;
  const kind = kindOfBlock(block);
  const what = kind === null ? null : dispatch.kinds[kind];
  const at = clockOf(ghostOf === undefined ? block.starts_at : (block.proposal?.starts_at ?? block.starts_at));
  const drive = driveTo(props.visit);
  const isTight = drive !== null && gap !== undefined && isAhead(block) && gap < drive;
  const stands =
    ghostOf === undefined
      ? standOf(block, board.now)
      : { key: "proposed", words: dispatch.chips.proposed, tone: STATE_TONES.visit.move_asked };
  const known = drive === null ? null : copy.drive(drive);
  const driveSaid = isTight ? tight(drive, gap) : known;
  const isDone = stands?.key === "done";
  const whole = [
    dotted(at, what),
    driveSaid !== null && <span className={isTight ? styles.dayVisitTight : undefined}>{driveSaid}</span>,
  ].filter((line) => line !== false);
  return (
    <VisitBlock
      look={ghostOf === undefined ? lookOf(block) : "proposed"}
      size="board"
      narrow={narrow}
      done={isDone}
      title={block.client ?? <NoValue />}
      lines={narrow ? [at] : whole}
      state={isDone ? null : stands}
      label={dispatch.board.block(
        nameOf(job),
        plainDay(ghostOf === undefined ? job.date : board.date),
        at,
        what,
        driveSaid,
        stands?.words ?? null,
      )}
      onOpen={(from) => {
        board.onOpen(job, from);
      }}
    />
  );
}

/** The visits nobody is on that day, pinned at the top in the error's tone; each opens its drawer. */
function nobodyRow(props: Props, steps: readonly number[], jobs: readonly Unassigned[]): TimelineRow {
  const spans = jobs.map((job) => {
    const from = minuteOfDay(job.starts_at);
    return { from, to: from + job.minutes, job };
  });
  return {
    key: "nobody",
    head: tasks.groups.unassigned_visit,
    mark: (
      <span className={styles.nobodyMark}>
        <Icon d={ACTION_ICONS.triangleExclamationPoint} size="sm" />
      </span>
    ),
    meta: copy.nobodyMeta(jobs.length),
    tone: "warning",
    cells: cellsOf(steps, spans, []).map((cell): TimelineCell => {
      const key = `nobody/${String(cell.from)}`;
      if (cell.kind !== "busy") return { key, span: cell.span, look: "idle" };
      return {
        key,
        span: cell.span,
        look: "visits",
        children: [cell.busy, ...cell.within].map(({ job }) => {
          const at = clockOf(job.starts_at);
          const what = job.type === null ? null : dispatch.typeNames[job.type];
          const held = { kind: "unassigned", job } as const;
          return (
            <VisitBlock
              key={job.appointment_id}
              look="nobody"
              size="board"
              narrow={cell.span === 1}
              title={job.client ?? <NoValue />}
              lines={[cell.span === 1 ? at : dotted(at, what)]}
              label={dispatch.board.block(nameOf(held), plainDay(props.date), at, what)}
              onOpen={(from) => {
                props.onOpen(held, from);
              }}
            />
          );
        }),
      };
    }),
  };
}

/** How far into today's day it is now, to the minute; null on another day, and before or after its hours. */
function nowIn(steps: readonly number[], date: string, now: number): TimelineNow | null {
  const iso = new Date(now).toISOString();
  if (indiaDate(iso) !== date) return null;
  const soFar = (minuteOfDay(iso) - (steps[0] ?? 0)) / STEP_MINUTES;
  if (soFar < 0 || soFar >= steps.length) return null;
  const time = clockOf(iso);
  return { at: soFar, time, said: copy.now(time) };
}

/** A technician's visits that day as booked, in time order. */
const bookedOf = (blocks: readonly Block[]): Visit[] =>
  blocks
    .map((block) => {
      const from = minuteOfDay(block.starts_at);
      return { from, to: from + block.minutes, block };
    })
    .sort((one, other) => one.from - other.from)
    .map((visit, index, day) => {
      const before = day[index - 1];
      return { ...visit, gap: before === undefined || isOver(before.block) ? undefined : visit.from - before.to };
    });

/** The drive to a visit, in minutes: to where it is booked, not to where a move would put it. */
const driveTo = ({ block, ghostOf }: Visit): number | null => (ghostOf === undefined ? block.drive_minutes : null);

/** The time a technician's visits take, with the drive to the first, so a day they set off early for begins there. */
function spansOf([first, ...rest]: readonly Visit[]) {
  if (first === undefined) return [];
  return [{ from: Math.max(0, first.from - (driveTo(first) ?? 0)), to: first.to }, ...rest];
}

export function DayBoard(props: Props) {
  const blocksOf = (row: BoardRow) => row.days.find((day) => day.date === props.date)?.blocks ?? [];
  // The visits a proposed move would bring to this day, on the technician it would go to, until the client answers.
  const ghosts = props.board.technicians.flatMap((technician) =>
    technician.days.flatMap((day) =>
      day.blocks.flatMap((block) => {
        const proposal = block.proposal;
        if (proposal?.date !== props.date || proposal.starts_at === null) return [];
        const from = minuteOfDay(proposal.starts_at);
        const visit: Visit = {
          from,
          to: from + block.minutes,
          block,
          ghostOf: { technician, date: day.date },
        };
        return [{ on: proposal.technician_id, visit }];
      }),
    ),
  );
  const visitsOf = (row: BoardRow): Visit[] => [
    ...bookedOf(blocksOf(row)),
    ...ghosts.filter((ghost) => ghost.on === row.technician_id).map((ghost) => ghost.visit),
  ];
  const nobody = props.board.unassigned.filter((job) => (job.date ?? indiaDate(job.starts_at)) === props.date);
  const nobodySpans = nobody.map((job) => {
    const from = minuteOfDay(job.starts_at);
    return { from, to: from + job.minutes };
  });
  const steps = stepsOf([...props.rows.flatMap((row) => spansOf(visitsOf(row))), ...nobodySpans]);
  const dayMinutes = steps.length * STEP_MINUTES;
  const rows: TimelineRow[] = props.rows.map((row) => {
    const visits = visitsOf(row).filter((visit) => visit.ghostOf === undefined);
    const booked = visits.reduce((sum, visit) => sum + visit.to - visit.from, 0);
    const at = lastAt(blocksOf(row), props.now);
    const off = visits.length === 0 ? offDay(props.board, row, props.date) : null;
    return {
      key: row.technician_id,
      head: row.name,
      mark: <Initials name={row.name} small />,
      meta: at ?? copy.rowMeta(row.zone, visits.length, booked),
      load: dayMinutes === 0 ? 0 : booked / dayMinutes,
      cells:
        off !== null
          ? [{ key: `${row.technician_id}/away`, span: steps.length, look: "leave", children: off }]
          : rowCells(
              props,
              row,
              steps,
              visitsOf(row).filter((visit) => ofKind(visit.block, props.kind)),
            ),
    };
  });
  const nobodyShown = nobody.filter((job) => ofKind(job, props.kind));
  const label = copy.label(plainDay(props.date));
  return (
    <>
      <VisuallyHidden as="h2" id="day-board">
        {label}
      </VisuallyHidden>
      <DayTimeline
        label={label}
        labelledBy="day-board"
        steps={steps.map((minute) => ({ key: String(minute), label: hourLabel(minute) }))}
        rows={nobodyShown.length === 0 ? rows : [nobodyRow(props, steps, nobodyShown), ...rows]}
        now={nowIn(steps, props.date, props.now)}
      />
      <BoardKey as="div" />
    </>
  );
}

export type BoardView = "day" | "week";

/**
 * The board's view as it opens: the day, unless the address names a week, a visit or a search, which the week shows
 * whole, or a view of its own.
 */
export const firstView = (asked: {
  readonly view: BoardView | null;
  readonly from: string | null;
  readonly visit: string | null;
  readonly find: string;
}): BoardView => asked.view ?? (asked.from !== null || asked.visit !== null || asked.find !== "" ? "week" : "day");

/** The day the Day view shows: the one chosen while the week holds it, else today, else the week's first. */
export function shownDay(dates: readonly string[], chosen: string | null, today: string): string | undefined {
  if (chosen !== null && dates.includes(chosen)) return chosen;
  return dates.includes(today) ? today : dates[0];
}
