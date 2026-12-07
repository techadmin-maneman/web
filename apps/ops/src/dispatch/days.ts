// A technician's days as the week draws them, in the desk's grid (./Grid.tsx) and a phone's list (./PhoneWeek.tsx):
// the visits on each, the visits a proposed move would bring to it, and the technician's leave.

import { timeRange, UNBROKEN } from "@rules/lib/time-range.ts";
import type { Block, Board, BoardRow } from "../api.ts";

/** The technician's leave on a day: whole days, both ends included, clipped to this week; or part of one day. */
const leaveOn = (leave: Board["leave"], technicianId: string, date: string) =>
  leave.find((period) => period.technician_id === technicianId && period.from <= date && date <= period.to);

/** A technician's day, as the board's days are looked up. */
export const dayKey = (technicianId: string, date: string) => `${technicianId} ${date}`;

export const NO_BLOCKS: readonly Block[] = [];

/** A visit where a proposed move would take it, on that technician's day, until the client answers. */
export interface Ghost {
  readonly block: Block;
  /** Whose the visit is now, and its day: the drawer the ghost opens is the visit's own. */
  readonly technician: BoardRow;
  readonly date: string;
}

export const NO_GHOSTS: readonly Ghost[] = [];

/** How many of a day's visits are still to be worked: on a day of leave, the visits left to move. */
export const waitingOn = (blocks: readonly Block[]): number =>
  blocks.filter((block) => block.status === "scheduled" || block.status === "dispatched").length;

/** Each technician's blocks by day, and the days they are away, read once from each answer of the board. */
export interface Days {
  readonly blocks: ReadonlyMap<string, readonly Block[]>;
  /** The visits proposed onto each day, by the technician and day they would go to. */
  readonly ghosts: ReadonlyMap<string, readonly Ghost[]>;
  readonly away: ReadonlySet<string>;
  /** The hours of leave over part of a day, "2–5 pm". */
  readonly awayHours: ReadonlyMap<string, string>;
}

export function daysOf(board: Board): Days {
  const blocks = new Map<string, readonly Block[]>();
  const ghosts = new Map<string, Ghost[]>();
  const away = new Set<string>();
  const awayHours = new Map<string, string>();
  for (const row of board.technicians) {
    for (const day of row.days) {
      blocks.set(dayKey(row.technician_id, day.date), day.blocks);
      for (const block of day.blocks) {
        if (block.proposal === null) continue;
        const key = dayKey(block.proposal.technician_id, block.proposal.date);
        ghosts.set(key, [...(ghosts.get(key) ?? []), { block, technician: row, date: day.date }]);
      }
    }
    for (const date of board.dates) {
      const leave = leaveOn(board.leave, row.technician_id, date);
      const key = dayKey(row.technician_id, date);
      if (leave === undefined) continue;
      if (leave.from_time === null || leave.to_time === null) away.add(key);
      else awayHours.set(key, timeRange(leave.from_time, leave.to_time, UNBROKEN));
    }
  }
  return { blocks, ghosts, away, awayHours };
}
