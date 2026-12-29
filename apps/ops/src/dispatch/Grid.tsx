// The board's grid: technicians down, seven days across, each day headed by its utilisation, the header and names
// staying put as it scrolls. A visit is moved from its drawer, to a day and start chosen from the list above the board
// (./MoveBar.tsx), not dragged. A search outlines what it found. A row, a day and a block draw again only when what they
// show changes.

import { inTraining } from "@rules/policy/training.ts";
import { kindOfBlock } from "./kinds.ts";
import { Button } from "@maneman/ui/Button";
import { Table } from "@maneman/ui/Table";
import { Tile } from "@maneman/ui/Tile";
import { Badge } from "@maneman/ui/Badge";
import { capsLook } from "@maneman/ui/Caps";
import { classes } from "@maneman/ui/classes";
import { DriveSwatch } from "@maneman/ui/DayTimeline";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useNearView } from "@maneman/ui/useNearView";
import { clockOf } from "@maneman/web-kit/dates";
import { areaWhole } from "@maneman/web-kit/kept-whole";
import { memo, useMemo } from "react";
import type { Block, Board, BoardRow } from "../api.ts";
import { dispatch } from "../content.ts";
import { dayKey, daysOf, NO_BLOCKS, NO_GHOSTS, waitingOn, type Days, type Ghost } from "./days.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./grid.module.css";
import { begunWord, isMovable, nameOf, windowWord, type Job } from "./job.ts";
import { NoValue } from "@maneman/ui/NoValue";
import { plainDay } from "@maneman/web-kit/plain-date";
import { STATE_TONES } from "../lib/state-tones.ts";

/** "Fri 19", as a column is headed. */
const dayHead = (date: string) => plainDay(date).split(" ").slice(0, 2).join(" ");

/** A block's kind in short: "service", or "consultation and first fit" for the two in one visit. */
function shortKind(block: Block): string | null {
  if (block.one_visit) return dispatch.oneVisitShort;
  return block.type === null ? null : dispatch.types[block.type];
}

/** A block's second line: "Sec 65 · service". */
const whatOf = (block: Block) =>
  [block.sector === null ? null : areaWhole(block.sector), shortKind(block)]
    .filter((part): part is string => typeof part === "string")
    .join(" · ");

/** "10:30 am", "4:00 pm": when a block starts, as every surface writes a time. */
const startOf = (block: Block): string => clockOf(block.starts_at);

/** Each kind's ink, as the redesign draws it: a first fit, alone or with its consultation, on ink; the rest edged. */
const INKS = {
  service: styles.svc,
  consultation: styles.con,
  one_visit: styles.oneVisit,
  first_fit: styles.fit,
  replacement: styles.repl,
} as const;

const inkOf = (block: Block): string | undefined => INKS[kindOfBlock(block) ?? "service"];

/** "Blocks are sized by slot: consultation and service 1, replacement 1.5, first fit 2." */
function sizeOf(block: Block): string | undefined {
  if (block.slots >= 2) return styles.slots2;
  if (block.slots > 1) return styles.slots15;
  return styles.slots1;
}

/** Whether a block is one the search found; null when the search names no block. */
type Found = ((block: Block) => boolean) | null;

interface BlockButtonProps {
  readonly block: Block;
  readonly technician: BoardRow;
  readonly date: string;
  /** The search found it, so it is outlined and says so. */
  readonly matched: boolean;
  readonly onOpen: (job: Job, from: HTMLElement) => void;
}

/** A block's state where it is no longer simply booked: done, not done, or a move the client is asked about. */
function StateChip({ block }: { block: Block }) {
  const chips = dispatch.chips;
  if (block.status === "completed") return <Badge tone={STATE_TONES.visit.completed}>{chips.completed}</Badge>;
  if (block.status === "terminated") return <Badge tone={STATE_TONES.visit.terminated}>{chips.terminated}</Badge>;
  if (block.proposal !== null) return <Badge tone={STATE_TONES.visit.move_asked}>{chips.proposal}</Badge>;
  return null;
}

/** The block as a screen reader names it: the visit, its day and start, and done or how far it has got. */
function blockLabel(job: Job & { readonly kind: "block" }): string {
  const { block } = job;
  const where = [nameOf(job), plainDay(job.date), clockOf(block.starts_at)] as const;
  if (block.status === "completed") return dispatch.board.doneBlock(...where);
  const begun = begunWord(block);
  return begun === null ? dispatch.board.block(...where) : dispatch.board.begunBlock(...where, begun);
}

/** One visit on a technician's day, which opens its drawer. A visit done, or one the technician has begun, is drawn as such. */
const BlockButton = memo(function BlockButton({ block, technician, date, matched, onOpen }: BlockButtonProps) {
  const job = { kind: "block", block, technician, date } as const;
  const movable = isMovable(block);
  const begun = begunWord(block);
  return (
    <Tile
      className={classes(styles.block, inkOf(block), sizeOf(block), !movable && styles.finished)}
      data-appointment={block.appointment_id}
      data-match={matched ? "" : undefined}
      aria-label={matched ? dispatch.board.found(blockLabel(job)) : blockLabel(job)}
      onClick={(event) => {
        onOpen(job, event.currentTarget);
      }}
    >
      <span className={styles.who}>
        <span className={styles.name} title={block.client ?? undefined}>
          {block.client ?? <NoValue />}
        </span>
        <span className={styles.at}>{startOf(block)}</span>
      </span>
      <span className={styles.what}>{whatOf(block)}</span>
      {begun !== null && <span className={styles.what}>{begun}</span>}
      <StateChip block={block} />
    </Tile>
  );
});

/** A proposed move's new place: the visit drawn faint, at the start proposed, opening the visit's own drawer. */
const GhostButton = memo(function GhostButton({ ghost, onOpen }: { ghost: Ghost; onOpen: BlockButtonProps["onOpen"] }) {
  const { block } = ghost;
  if (block.proposal === null) return null;
  const { proposal } = block;
  const job = { kind: "block", block, technician: ghost.technician, date: ghost.date } as const;
  const at = proposal.starts_at === null ? windowWord(proposal.window) : clockOf(proposal.starts_at);
  return (
    <Tile
      className={classes(styles.block, styles.ghost, sizeOf(block))}
      data-ghost={block.appointment_id}
      aria-label={dispatch.board.ghost(nameOf(job), plainDay(proposal.date), at)}
      onClick={(event) => {
        onOpen(job, event.currentTarget);
      }}
    >
      <span className={styles.who}>
        <span className={styles.name} title={block.client ?? undefined}>
          {block.client ?? <NoValue />}
        </span>
        <span className={styles.at}>{at}</span>
      </span>
      <span className={styles.what}>{whatOf(block)}</span>
      <Badge tone={STATE_TONES.visit.move_asked}>{dispatch.chips.proposed}</Badge>
    </Tile>
  );
});

interface CellProps {
  readonly technician: BoardRow;
  readonly date: string;
  readonly blocks: readonly Block[];
  /** The visits a proposed move would bring to this day. */
  readonly ghosts: readonly Ghost[];
  /** Ops recorded leave for this technician on this day, so it takes no job. */
  readonly away: boolean;
  /** Leave over part of the day, "2:00 pm to 5:00 pm": the day still takes jobs outside it. */
  readonly awayHours: string | null;
  readonly found: Found;
  readonly onOpen: (job: Job, from: HTMLElement) => void;
}

/** The day's leave, and the jobs still booked on it, which the leave moved nowhere. */
function AwayMark({ technician, date, blocks }: { technician: BoardRow; date: string; blocks: readonly Block[] }) {
  const copy = dispatch.board;
  const stranded = waitingOn(blocks);
  const day = plainDay(date);
  const marked = stranded === 0 ? styles.awayMark : `${styles.awayMark ?? ""} ${styles.stranded ?? ""}`;
  return (
    <span className={classes(marked, capsLook())}>
      <span aria-hidden="true">{stranded === 0 ? copy.away : copy.stranded(stranded)}</span>
      <VisuallyHidden>
        {stranded === 0 ? copy.awayLabel(technician.name, day) : copy.strandedLabel(technician.name, day, stranded)}
      </VisuallyHidden>
    </span>
  );
}

/** A day of a technician in training, who takes no visits till it ends. */
function TrainingMark({ technician }: { technician: BoardRow }) {
  return (
    <span className={classes(styles.awayMark, capsLook())}>
      <span aria-hidden="true">{dispatch.board.trainingShort}</span>
      <VisuallyHidden>{dispatch.board.trainingLabel(technician.name)}</VisuallyHidden>
    </span>
  );
}

/** Leave over part of the day, which the room the board offers already keeps clear of. */
function AwayHoursMark({ technician, date, hours }: { technician: BoardRow; date: string; hours: string }) {
  const copy = dispatch.board;
  return (
    <span className={classes(styles.awayMark, capsLook())}>
      <span aria-hidden="true">{copy.awayFor(hours)}</span>
      <VisuallyHidden>{copy.awayForLabel(technician.name, plainDay(date), hours)}</VisuallyHidden>
    </span>
  );
}

/**
 * One technician's day: the blocks on it. A day marked away still draws whatever it holds — leave recorded after a job
 * was assigned must not hide that job.
 */
const Cell = memo(function Cell({ technician, date, blocks, ghosts, away, awayHours, found, onOpen }: CellProps) {
  // In training on this day, as booking judges it (ADR 0278).
  const training = inTraining(technician.training_until, date);
  return (
    <td className={away || training ? `${styles.cell ?? ""} ${styles.away ?? ""}` : styles.cell}>
      {away ? (
        <AwayMark technician={technician} date={date} blocks={blocks} />
      ) : (
        training && <TrainingMark technician={technician} />
      )}
      {awayHours !== null && <AwayHoursMark technician={technician} date={date} hours={awayHours} />}
      {blocks.map((block) => (
        <BlockButton
          key={block.appointment_id}
          block={block}
          technician={technician}
          date={date}
          matched={found?.(block) === true}
          onOpen={onOpen}
        />
      ))}
      {ghosts.map((ghost) => (
        <GhostButton key={ghost.block.appointment_id} ghost={ghost} onOpen={onOpen} />
      ))}
    </td>
  );
});

interface RowProps extends Omit<CellProps, "date" | "blocks" | "ghosts" | "away" | "awayHours"> {
  readonly dates: readonly string[];
  readonly days: Days;
}

const TechnicianRow = memo(function TechnicianRow({ technician, dates, days, ...cell }: RowProps) {
  return (
    <tr>
      <th className={styles.tech} scope="row">
        <span>{technician.name}</span>
        {technician.training_until !== null && inTraining(technician.training_until, dates[0] ?? "") ? (
          <span className={styles.zone}>{dispatch.board.inTraining(plainDay(technician.training_until))}</span>
        ) : (
          technician.zone !== null && <span className={styles.zone}>{technician.zone}</span>
        )}
      </th>
      {dates.map((date) => (
        <Cell
          {...cell}
          away={days.away.has(dayKey(technician.technician_id, date))}
          awayHours={days.awayHours.get(dayKey(technician.technician_id, date)) ?? null}
          blocks={days.blocks.get(dayKey(technician.technician_id, date)) ?? NO_BLOCKS}
          ghosts={days.ghosts.get(dayKey(technician.technician_id, date)) ?? NO_GHOSTS}
          date={date}
          key={date}
          technician={technician}
        />
      ))}
    </tr>
  );
});

/** Rows drawn at once; past them, each is drawn as it scrolls near, so a board of many technicians opens quickly. */
const ROWS_AT_ONCE = 60;

/** A row past the first ROWS_AT_ONCE: its technician's name, at a row's height, until it scrolls near. */
const LaterRow = memo(function LaterRow(props: RowProps) {
  const [row, near] = useNearView<HTMLTableRowElement>();
  if (near) return <TechnicianRow {...props} />;
  return (
    <tr ref={row}>
      <th className={styles.tech} scope="row">
        <span>{props.technician.name}</span>
      </th>
      <td className={styles.cell} colSpan={props.dates.length} />
    </tr>
  );
});

interface GridProps {
  readonly board: Board;
  /** The technicians to draw: the board's, narrowed by what ops searched for. */
  readonly rows: readonly BoardRow[];
  readonly found: Found;
  readonly onOpen: (job: Job, from: HTMLElement) => void;
  /** Opens a day's routes; null where the person's access does not reach them. */
  readonly onRoutes: ((date: string) => void) | null;
}

const KEYS = ["service", "consultation", "one_visit", "first_fit", "replacement"] as const;

/**
 * Beneath the board, the week's as its table's caption and the day's as a line: what each block's edge and each state
 * on a block says, and the day's drives.
 */
export function Legend({ as: Tag = "caption" }: { as?: "caption" | "p" }) {
  const words = dispatch.legend;
  return (
    <Tag className={classes(styles.legend, Tag === "p" && styles.dayLegend)}>
      <span className={styles.keys}>
        {KEYS.map((kind) => (
          <span key={kind} className={classes(typeLook("secondary", styles.key), INKS[kind])}>
            {dispatch.kinds[kind]}
          </span>
        ))}
        <span className={classes(typeLook("secondary", styles.key), styles.ghost)}>{words.ghost}</span>
        {Tag === "p" && (
          <span className={typeLook("secondary", styles.driveKey)}>
            <DriveSwatch />
            {dispatch.drawer.rows.drive}
          </span>
        )}
        <Badge tone={STATE_TONES.visit.completed}>{dispatch.chips.completed}</Badge>
        <Badge tone={STATE_TONES.visit.terminated}>{dispatch.chips.terminated}</Badge>
      </span>
    </Tag>
  );
}

export const Grid = memo(function Grid({ board, rows, found, onOpen, onRoutes }: GridProps) {
  const days = useMemo(() => daysOf(board), [board]);
  return (
    <Table plain className={styles.grid}>
      <Legend />
      <thead>
        <tr>
          <td className={styles.corner} />
          {board.dates.map((date) => {
            const percent = board.utilisation.find((day) => day.date === date)?.percent ?? 0;
            return (
              <th className={styles.day} key={date} scope="col">
                <span className={styles.dayName}>{dayHead(date)}</span>
                <span className={percent >= dispatch.peak ? styles.peak : styles.util}>
                  {dispatch.util(percent)}
                  {percent >= dispatch.peak && <VisuallyHidden>, {dispatch.peakDay}</VisuallyHidden>}
                </span>
                {onRoutes !== null && (
                  <Button
                    variant="secondary"
                    size="small"
                    words
                    inRow
                    className={styles.dayMap}
                    aria-label={dispatch.routes.openLabel(dayHead(date))}
                    onClick={() => {
                      onRoutes(date);
                    }}
                  >
                    {dispatch.routes.open}
                  </Button>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((technician, index) => {
          const Row = index < ROWS_AT_ONCE ? TechnicianRow : LaterRow;
          return (
            <Row
              key={technician.technician_id}
              technician={technician}
              dates={board.dates}
              days={days}
              found={found}
              onOpen={onOpen}
            />
          );
        })}
      </tbody>
    </Table>
  );
});
