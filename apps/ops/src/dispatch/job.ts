// What the dispatch board has in hand: a block already on a technician's day,
// or a job from the unassigned tray. The two are moved the same way and are
// written by the same two routes, so the board holds them under one type.

import type { Block, Board, BoardClient, BookingWindow, BoardRow, MoveReason, Shown, Unassigned } from "../api.ts";
import { clockOf, indiaDate } from "@maneman/web-kit/dates";
import { areaWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import { asksTheClient } from "@rules/policy/dispatch.ts";
import type { VisitState } from "@maneman/ui/VisitBlock";
import { dispatch } from "../content.ts";
import { STATE_TONES } from "../lib/state-tones.ts";
import { kindOfBlock } from "./kinds.ts";

/** A window as the board names it. */
export const windowWord = (window: BookingWindow): string => dispatch.windows[window];

export interface BlockJob {
  readonly kind: "block";
  readonly block: Block;
  readonly technician: BoardRow;
  readonly date: string;
}

export interface TrayJob {
  readonly kind: "unassigned";
  readonly job: Unassigned;
}

export type Job = BlockJob | TrayJob;

/** Where a job is being put: one technician's window on one day. */
export interface Target {
  readonly technician: BoardRow;
  readonly date: string;
  /** The window of the day's first free start, which a move with no start chosen takes. */
  readonly window: BookingWindow;
  /** The start chosen in the move's sheet, once it is sent. */
  readonly start?: string;
}

/** When a move puts the job: "10:30 am" once a start is chosen, else its window. */
export const atOf = (to: Target): string => (to.start === undefined ? windowWord(to.window) : clockOf(to.start));

export const idOf = (job: Job): string => (job.kind === "block" ? job.block.appointment_id : job.job.appointment_id);

/** A visit's block on a technician's day, as the grid draws it; null where the board holds it on no technician. */
export function blockOn(board: Pick<Board, "technicians">, appointmentId: string): BlockJob | null {
  for (const technician of board.technicians) {
    for (const day of technician.days) {
      const block = day.blocks.find((each) => each.appointment_id === appointmentId);
      if (block !== undefined) return { kind: "block", block, technician, date: day.date };
    }
  }
  return null;
}

/** The client the board writes on a block: "Rohit M.". */
const clientOf = (job: Job): string | null => (job.kind === "block" ? job.block.client : job.job.client);

/** The client in full, with what reaches them; none for one erased. */
export const personOf = (job: Job): BoardClient | null => (job.kind === "block" ? job.block.person : job.job.person);

/** The kind of visit a job is, where it has one. */
export const typeOf = (job: Job) => (job.kind === "block" ? job.block.type : job.job.type);

/** The sector the job is in, which is as near an address as a block carries: "Sec 12" kept on one line. */
const sectorOf = (job: Job): string | null => {
  const sector = job.kind === "block" ? job.block.sector : job.job.sector;
  return sector === null ? null : areaWhole(sector);
};

/**
 * What the board calls a job: the client on the block, or, where there is
 * none, the kind of visit and where it is.
 */
export function nameOf(job: Job): string {
  const client = clientOf(job);
  if (client !== null) return client;
  const type = typeOf(job);
  const parts = [type === null ? null : dispatch.typeNames[type], sectorOf(job)].filter(
    (part): part is string => typeof part === "string",
  );
  return parts.length === 0 ? dispatch.unnamed : parts.join(" · ");
}

/** The job as a sheet or a line over the board names it: the client in full, where the board's card is cramped. */
export const fullNameOf = (job: Job): string => personOf(job)?.name ?? nameOf(job);

/**
 * All a visit's block shows, as a screen reader hears it: whose it is, its day and time, its area where the block gives
 * it, its kind, the drive to it and how it stands. One with no client is called by its kind and area already.
 */
export function blockSaid(
  { block, ...job }: BlockJob,
  shows: { date: string; at: string; area?: boolean; drive: string | null; state: string | null },
): string {
  const kind = kindOfBlock(block);
  const isNamed = clientOf({ ...job, block }) !== null;
  return dispatch.board.block(
    nameOf({ ...job, block }),
    plainDay(shows.date),
    shows.at,
    isNamed && shows.area === true ? block.sector : null,
    isNamed && kind !== null ? dispatch.kinds[kind] : null,
    shows.drive,
    shows.state,
  );
}

/** The day and window a job stands in now, which the tray's jobs have as well. */
export function whenOf(job: Job): { readonly date: string | null; readonly window: BookingWindow | null } {
  if (job.kind === "block") return { date: job.date, window: job.block.window };
  return { date: job.job.date, window: job.job.offered_window };
}

/**
 * The job as the board shows it, which a move sends so a stale board is refused. A tray job still on a
 * technician who was switched off is theirs until it moves.
 */
export function shownOf(job: Job): Shown {
  if (job.kind === "block") return { technicianId: job.technician.technician_id, startsAt: job.block.starts_at };
  return { technicianId: job.job.was_technician?.id ?? null, startsAt: job.job.starts_at };
}

/** When the job starts now, on a technician's day or in the tray. */
export const startOf = (job: Job): string => (job.kind === "block" ? job.block.starts_at : job.job.starts_at);

/**
 * Whether a move to this target changes the job's time, which is what the client is told of: its start, where the
 * board knows where the move lands it, else its day or window.
 */
export function changesTime(job: Job, to: Target, landsAt: string | null = null): boolean {
  if (landsAt !== null) return Date.parse(landsAt) !== Date.parse(startOf(job));
  const was = whenOf(job);
  return was.date !== to.date || was.window !== to.window;
}

/** Whether this move is asked of the client rather than made: their visit to another day, for a reason not theirs. */
export function asksTheClientOf(job: Job, to: Target, reason: MoveReason | null): boolean {
  const { date } = whenOf(job);
  if (reason === null || date === null) return false;
  return asksTheClient({ reason, sameDay: date === to.date });
}

/** A visit done stays where it was worked, and one the technician has begun where they are working it. */
export const isMovable = (block: Block): boolean =>
  block.status !== "completed" &&
  block.status !== "terminated" &&
  block.status !== "in_progress" &&
  block.begun === null;

/** A visit the technician has checked in at and gone no further: it moves once ops choose to clear the check-in. */
export const movesIfCheckInCleared = (block: Block): boolean =>
  block.begun === "arrived" && (block.status === "scheduled" || block.status === "dispatched");

type Stands = "not_done" | "done" | "under_way" | "arrived" | "late" | "move_asked";

/** How a visit stands, in its words and their tone. */
export interface Standing extends VisitState {
  readonly key: Stands;
}

const { chips } = dispatch;
const STANDING: Readonly<Record<Stands, Standing>> = {
  not_done: { key: "not_done", words: chips.terminated, tone: STATE_TONES.visit.terminated },
  done: { key: "done", words: chips.completed, tone: STATE_TONES.visit.completed },
  under_way: { key: "under_way", words: dispatch.board.begun.started, tone: STATE_TONES.visit.started },
  arrived: { key: "arrived", words: dispatch.board.begun.arrived, tone: STATE_TONES.visit.arrived },
  late: { key: "late", words: dispatch.day.late, tone: STATE_TONES.visit.late },
  move_asked: { key: "move_asked", words: chips.proposal, tone: STATE_TONES.visit.move_asked },
};

function standsAs({ status, begun, starts_at, proposal }: Block, now: number): Stands | null {
  // First: a no-show closed on the technician's phone is terminated and closed both.
  if (status === "terminated") return "not_done";
  if (status === "completed" || begun === "closed") return "done";
  if (begun === "started" || (status === "in_progress" && begun === null)) return "under_way";
  if (begun === "arrived") return "arrived";
  if (Date.parse(starts_at) < now) return "late";
  return proposal === null ? null : "move_asked";
}

/** How a visit stands, the same on the day, the week and a phone; null for one simply booked. */
export function standOf(block: Block, now: number): Standing | null {
  const stands = standsAs(block, now);
  return stands === null ? null : STANDING[stands];
}

/** What ops may do to a visit for its client from the board, besides moving it. */
export type VisitChange = "cancel" | "close";

const NOT_BEGUN: readonly Block["status"][] = ["scheduled", "dispatched"];
const OPEN: readonly Block["status"][] = ["scheduled", "dispatched", "in_progress"];

/**
 * Cancelled while it is still ahead and the technician has not begun it, or closed by hand once its time has come,
 * while neither their phone nor anyone has closed it.
 */
export function changeOf(block: Block, now: number): VisitChange | null {
  if (Date.parse(block.starts_at) > now) {
    return NOT_BEGUN.includes(block.status) && block.begun === null ? "cancel" : null;
  }
  return OPEN.includes(block.status) && block.begun !== "closed" ? "close" : null;
}

/**
 * Whether ops may let the technician check in past the geofence: a visit today they have not checked in to, as when the
 * address's pin is far from the door.
 */
export const mayLetIn = (block: Block, now: number): boolean =>
  block.status === "scheduled" &&
  block.begun === null &&
  indiaDate(block.starts_at) === indiaDate(new Date(now).toISOString());
