// A technician's day on a phone (./PhoneDay.tsx, ./PhoneWeek.tsx): any leave, then a row for each visit, when it starts
// and whom it is for over what it is and the drive to it, and how it stands where that says more than booked; then the
// visits a proposed move would bring, as a desk draws them. A row opens the drawer its visit opens on a desk.

import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { NoValue } from "@maneman/ui/NoValue";
import { clockOf } from "@maneman/web-kit/dates";
import { areaWhole, dotted } from "@maneman/web-kit/kept-whole";
import { inTraining } from "@rules/policy/training.ts";
import type { ReactNode } from "react";
import type { Block, BoardRow } from "../api.ts";
import { dispatch } from "../content.ts";
import { dayKey, NO_BLOCKS, NO_GHOSTS, waitingOn, type Days, type Ghost } from "./days.ts";
import { windowWord, type Job } from "./job.ts";
import { kindOfBlock } from "./kinds.ts";
import styles from "./phone.module.css";
import { STATE_TONES } from "../lib/state-tones.ts";

type Open = (job: Job, from: HTMLElement) => void;

/** Where the keyboard is, which the drawer gives it back to. */
export const openerOf = (): HTMLElement =>
  document.activeElement instanceof HTMLElement ? document.activeElement : document.body;

export const kindOf = (block: Pick<Block, "type" | "one_visit">): string | undefined => {
  const kind = kindOfBlock(block);
  return kind === null ? undefined : dispatch.kinds[kind];
};

/** When a visit is and whom it is for, "9:00 am · Rohit M.". */
export const titleOf = (time: string, client: string | null): ReactNode =>
  client === null ? (
    <>
      {time} · <NoValue />
    </>
  ) : (
    dotted(time, client)
  );

const whatOf = (block: Block): string => dotted(kindOf(block), block.sector === null ? null : areaWhole(block.sector));

/** The drive to a visit, "24 min drive", kept whole so a narrow row wraps before it. */
const driveOf = ({ drive_minutes: minutes }: Block): string | null =>
  minutes === null ? null : dispatch.day.drive(minutes).replaceAll(" ", " ");

interface State {
  readonly words: string;
  readonly tone: "muted" | "attention" | "error";
}

/** How a visit stands: done or not, begun, asked to move, or past its start with nobody there. */
function stateOf(block: Block, now: number): State | null {
  const { chips } = dispatch;
  if (block.status === "completed" || block.begun === "closed") return { words: chips.completed, tone: "muted" };
  if (block.status === "terminated") return { words: chips.terminated, tone: STATE_TONES.visit.terminated };
  if (block.begun === "arrived" || block.begun === "started")
    return { words: dispatch.board.begun[block.begun], tone: "muted" };
  if (block.proposal !== null) return { words: chips.proposal, tone: STATE_TONES.visit.move_asked };
  const waiting = block.status === "scheduled" || block.status === "dispatched";
  return waiting && Date.parse(block.starts_at) < now
    ? { words: dispatch.day.late, tone: STATE_TONES.visit.late }
    : null;
}

/** The rule down a row's edge: pressing where nobody is there yet or it was not done, or the one a search found. */
function ruleOf(state: State | null, found: boolean): "error" | "attention" | undefined {
  if (state?.tone === "error") return "error";
  return found ? "attention" : undefined;
}

/** A technician's day as it is listed. */
export interface TechnicianDay {
  readonly row: BoardRow;
  readonly date: string;
  readonly now: number;
  readonly found: ((block: Block) => boolean) | null;
  readonly onOpen: Open;
}

function VisitRows(
  props: TechnicianDay & {
    readonly visits: readonly Block[];
    /** The visits a proposed move would bring to the day. */
    readonly ghosts: readonly Ghost[];
  },
) {
  const { row, visits, ghosts, date, now, found, onOpen } = props;
  return (
    <ListRows>
      {visits.map((block) => {
        const state = stateOf(block, now);
        return (
          <ListRow
            key={block.appointment_id}
            title={titleOf(clockOf(block.starts_at), block.client)}
            meta={dotted(whatOf(block), driveOf(block))}
            end={state?.words}
            endTone={state?.tone}
            rule={ruleOf(state, found?.(block) === true)}
            onClick={() => {
              onOpen({ kind: "block", block, technician: row, date }, openerOf());
            }}
          />
        );
      })}
      {ghosts.map(({ block, technician, date: from }) => (
        <ListRow
          key={`to ${block.appointment_id}`}
          title={titleOf(proposedAt(block), block.client)}
          meta={whatOf(block)}
          end={dispatch.chips.proposed}
          endTone={STATE_TONES.visit.move_asked}
          onClick={() => {
            onOpen({ kind: "block", block, technician, date: from }, openerOf());
          }}
        />
      ))}
    </ListRows>
  );
}

/** When a proposed move would start: its time, or its part of the day where it asks for no time. */
function proposedAt({ proposal }: Block): string {
  if (proposal === null) return "";
  return proposal.starts_at === null ? windowWord(proposal.window) : clockOf(proposal.starts_at);
}

/** In the order they start. */
const inOrder = (blocks: readonly Block[]): readonly Block[] =>
  [...blocks].sort((one, other) => one.starts_at.localeCompare(other.starts_at));

/** What a day with nothing to show says: a technician in training, a kind with none, or a day with none. */
function noneLine(training: boolean, narrowed: boolean): string {
  if (training) return dispatch.board.training;
  return narrowed ? dispatch.kinds.none : dispatch.routes.none;
}

/** The day's leave and the visits still booked on it, or the hours of it; null for a day worked whole. */
function leaveLine(days: Days, key: string, visits: readonly Block[]): string | null {
  const copy = dispatch.board;
  if (days.away.has(key)) return waitingOn(visits) === 0 ? copy.away : copy.stranded(waitingOn(visits));
  const hours = days.awayHours.get(key);
  return hours === undefined ? null : copy.awayFor(hours);
}

export function DayVisits(
  props: TechnicianDay & {
    readonly days: Days;
    /** Whether one kind of visit alone is shown: a day with none of it says so. */
    readonly narrowed: boolean;
    /** How a day with none says so: in a panel of its own, or a line among the week's. */
    readonly none: "panel" | "line";
  },
) {
  const { days, narrowed, none, ...day } = props;
  const key = dayKey(day.row.technician_id, day.date);
  const visits = inOrder(days.blocks.get(key) ?? NO_BLOCKS);
  const ghosts = days.ghosts.get(key) ?? NO_GHOSTS;
  const leave = leaveLine(days, key, visits);
  const empty = visits.length + ghosts.length === 0;
  return (
    <>
      {leave !== null && <EmptyState look="line" line={leave} />}
      {empty && !days.away.has(key) && (
        <div className={none === "panel" ? styles.none : undefined}>
          <EmptyState look={none} line={noneLine(inTraining(day.row.training_until, day.date), narrowed)} />
        </div>
      )}
      {!empty && <VisitRows {...day} visits={visits} ghosts={ghosts} />}
    </>
  );
}
