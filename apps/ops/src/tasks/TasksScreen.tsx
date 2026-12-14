// Tasks (ADR 0227): one table of every task the person's access reaches, the longest overdue first, narrowed to their
// own, nobody's or the overdue, one kind or a client. A task is a row in a queue the database keeps
// (src/policy/tasks.ts), so it leaves when that row is decided. A row opens its drawer (./TaskDetail.tsx) and ends with
// its step (./RowStep.tsx); on a phone the rows are a list.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useRowSelection } from "@maneman/ui/useRowSelection";
import { TabButton, Tabs } from "@maneman/ui/Tabs";
import { TextButton } from "@maneman/ui/TextLink";
import { Toast } from "@maneman/ui/Toast";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { WholeWords } from "@maneman/ui/WholeWords";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaClock, indiaDate, shortDate } from "@maneman/web-kit/dates";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api, type Tasks } from "../api.ts";
import { needsAHand, tasks } from "../content.ts";
import { useHeaderSub } from "../frame/PageHead.tsx";
import { taskNeed, useAccess, whoami } from "../lib/access.ts";
import { dueRule } from "../lib/due.ts";
import { Left } from "../lib/Left.tsx";
import { useIsPhone } from "../lib/media.ts";
import { subjectOf } from "../lib/task-links.ts";
import { useCity } from "../lib/city.ts";
import { readTasks } from "../lib/waiting.ts";
import { NeedsAHand } from "./NeedsAHand.tsx";
import { BulkActions } from "./BulkActions.tsx";
import { keyOf, TaskTable, type Listed } from "./TaskTable.tsx";
import { TaskDrawer, type Acting } from "./TaskDetail.tsx";
import { TaskFilters } from "./TaskFilters.tsx";
import { WriteTask } from "./WriteTask.tsx";
import {
  filterOf,
  narrowed,
  NO_FILTER,
  ownedBy,
  rowsIn,
  viewCounts,
  without,
  type Row,
  type TaskFilter,
} from "./task-views.ts";
import { subOf } from "./task-subs.ts";
import styles from "./tasks-screen.module.css";

/** As many as one look down the table takes in; the rest once ops ask for them. */
const SHOWN_FIRST = 50;

/** The board, read with the tasks lapsed off it or without, and the switch between the two. */
function useBoard() {
  const [withLapsed, setWithLapsed] = useState(false);
  const { city } = useCity();
  const read = useCallback(() => (withLapsed ? api.tasksWithLapsed(city) : readTasks(city)), [withLapsed, city]);
  const [loaded, retry, change] = useLoad(read, `tasks ${String(withLapsed)} ${city ?? ""}`);
  const toggle = () => {
    setWithLapsed((was) => !was);
  };
  return { loaded, retry, change, lapsed: { shown: withLapsed, toggle } };
}

/** What the board leaves out: more than one look reads, and the tasks lapsed off it, with a way to show them. */
function BoardNotes(props: { truncated: boolean; lapsed: number; shown: boolean; onToggle: () => void }) {
  return (
    <>
      {props.truncated && <p className={styles.note}>{tasks.truncated}</p>}
      {(props.lapsed > 0 || props.shown) && (
        <p className={styles.note}>
          {props.shown ? null : <>{tasks.lapsed(props.lapsed)} </>}
          <TextButton icon={ACTION_ICONS.eye} tone="muted" compact onClick={props.onToggle}>
            {props.shown ? tasks.hideLapsed : tasks.showLapsed}
          </TextButton>
        </p>
      )}
    </>
  );
}

/** Every task on the board, and whose it is, the longest overdue first; none while it is read. */
function rowsOf(board: Tasks | null): Row[] {
  if (board === null) return [];
  return board.groups.flatMap(rowsIn).sort((one, other) => Date.parse(one.task.due) - Date.parse(other.task.due));
}

function TaskList({ rows, now, onOpen }: Listed) {
  return (
    <ListRows inPanel>
      {rows.map((row) => {
        const subject = subjectOf(row.group, row.task);
        const sub = subOf(row.task, now);
        return (
          <ListRow
            key={keyOf(row)}
            title={tasks.groups[row.group]}
            meta={<WholeWords text={dotted(subject, sub)} />}
            end={<Left due={row.task.due} now={now} />}
            endTone="plain"
            rule={dueRule(row.task.due, now)}
            onClick={() => {
              onOpen(row);
            }}
          />
        );
      })}
    </ListRows>
  );
}

/** The way to the rows past the first fifty, and back; nothing where there are no more. */
function MoreRows({ found, all, onToggle }: { found: number; all: boolean; onToggle: (all: boolean) => void }) {
  if (found <= SHOWN_FIRST) return null;
  return (
    <p className={styles.more}>
      <TextButton
        tone="muted"
        compact
        icon={all ? ACTION_ICONS.chevronUp : ACTION_ICONS.chevronDown}
        onClick={() => {
          onToggle(!all);
        }}
      >
        {all ? tasks.fewer : tasks.more(found - SHOWN_FIRST)}
      </TextButton>
    </p>
  );
}

/** The title's line of figures with none to say yet, which holds its place. */
const NOT_READ = "\u00a0";

/**
 * How many are open and how many of those overdue, beside the page's title; told to the page for its Tasks tab. Neither
 * says none of a board not read.
 */
function useOpenCount(
  counts: { open: number; overdue: number } | null,
  alerts: number,
  onOpen: (count: number) => void,
) {
  const open = counts?.open ?? null;
  useHeaderSub(counts === null ? NOT_READ : tasks.openWithAlerts(counts.open, counts.overdue, alerts));
  useEffect(() => {
    if (open !== null) onOpen(open);
  }, [open, onOpen]);
}

/** What the queue is given: the alerts counted beside it, where to say how many are open, and what it is narrowed to. */
interface QueueProps {
  readonly heading: RefObject<HTMLHeadingElement | null>;
  readonly alerts: number;
  readonly onOpen: (count: number) => void;
  readonly filter: TaskFilter;
  readonly onFilter: (filter: TaskFilter) => void;
}

/** "Tue 24 Nov, 10 am": when a snoozed task comes back. */
const snoozedUntil = (until: string): string => `${shortDate(indiaDate(until))}, ${indiaClock(until)}`;

/** What a person may do to each row, and what follows: its owner changed, it closed, or it snoozed. */
function actingOnRows(on: {
  me: string | null;
  board: Tasks;
  access: ReturnType<typeof useAccess>;
  onOwner: (row: Row, owner: string | null) => void;
  onClosed: (row: Row) => void;
  onSnoozed: (row: Row, until: string) => void;
}) {
  return (row: Row): Acting => ({
    me: on.me,
    staff: on.board.staff,
    mayOwn: on.access.reaches(taskNeed(row.group, "act")),
    closable:
      (on.board.groups.find((group) => group.group === row.group)?.closable ?? false) &&
      on.access.mayCall("POST /api/tasks/{group}/{id}/close"),
    snoozable: on.board.groups.find((group) => group.group === row.group)?.snoozable ?? false,
    owner: row.owner,
    onOwner: (owner) => {
      on.onOwner(row, owner);
    },
    onClosed: () => {
      on.onClosed(row);
    },
    onSnoozed: (until) => {
      on.onSnoozed(row, until);
    },
  });
}

function TaskQueue({ heading, alerts, onOpen, filter, onFilter }: QueueProps) {
  const { loaded, retry, change, lapsed } = useBoard();
  const [signedIn] = useLoad(whoami);
  const access = useAccess();
  const phone = useIsPhone();
  const [opened, setOpened] = useState<string | null>(null);
  const [snoozed, setSnoozed] = useState<{ until: string; count: number } | null>(null);
  const [all, setAll] = useState(false);
  const board = valueOfLoad(loaded);
  const now = new Date(apiNow());
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as : null;
  const rows = rowsOf(board);
  const whole = board === null ? null : viewCounts(board.groups, { filter: NO_FILTER, me, now });
  useOpenCount(whole === null ? null : { open: whole.all, overdue: whole.overdue }, alerts, onOpen);
  const found = narrowed(rows, filter, me, now);
  const listed = all ? found : found.slice(0, SHOWN_FIRST);
  const selection = useRowSelection(listed.map(keyOf));

  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  if (board === null) return <PanelLoading />;
  const openRow = rows.find((row) => keyOf(row) === opened);
  const closeRow = (row: Row) => {
    change((was) => without(was, row, { me, now }));
    // The row is gone, so the keyboard goes to the list rather than to the top of the page.
    heading.current?.focus();
  };

  const actingOn = actingOnRows({
    me,
    board,
    access,
    onOwner: (row, owner) => {
      change((was) => ownedBy(was, row, owner, { me, now }));
    },
    onClosed: closeRow,
    onSnoozed: (row, until) => {
      closeRow(row);
      setSnoozed((was) => ({ until, count: (was?.count ?? 0) + 1 }));
    },
  });

  const chosen = listed.filter((row) => selection.selected.has(keyOf(row)));
  // A row is chosen only where the person may change whose it is, or close it.
  const chooses = !phone && listed.some((row) => actingOn(row).mayOwn || actingOn(row).closable);
  const shown = {
    rows: listed,
    now,
    onOpen: (row: Row) => {
      setOpened(keyOf(row));
    },
    onBooked: closeRow,
    actingOn,
    selection: chooses ? selection : null,
  };
  return (
    <>
      <WriteTask me={me} staff={board.staff} />
      {snoozed !== null && <Toast key={snoozed.count}>{tasks.snooze.done(snoozedUntil(snoozed.until))}</Toast>}
      <TaskFilters filter={filter} counts={viewCounts(board.groups, { filter, me, now })} onFilter={onFilter} />
      <BoardNotes truncated={board.truncated} lapsed={board.lapsed} shown={lapsed.shown} onToggle={lapsed.toggle} />
      {chooses && <BulkActions rows={chosen} actingOn={actingOn} onClear={selection.clear} onKeep={selection.only} />}
      <Panel titleId="tasks" title={tasks.title} headingRef={heading}>
        {found.length === 0 && <EmptyState look="panel" line={tasks.empty} />}
        {found.length > 0 && (phone ? <TaskList {...shown} /> : <TaskTable {...shown} />)}
        <MoreRows found={found.length} all={all} onToggle={setAll} />
      </Panel>
      {openRow !== undefined && (
        <TaskDrawer
          group={openRow.group}
          task={openRow.task}
          subject={subjectOf(openRow.group, openRow.task)}
          now={now}
          acting={actingOn(openRow)}
          onDismiss={() => {
            setOpened(null);
          }}
        />
      )}
    </>
  );
}

/**
 * Which of the two is open. The last alert gone takes its tab with it: the tasks are opened, so an alert raised later
 * does not take them away, and the keyboard goes to their heading where it was left with nothing.
 */
function useView(alerts: number | null, tasksHeading: RefObject<HTMLHeadingElement | null>) {
  const [view, setView] = useState<"tasks" | "alerts">("tasks");
  useEffect(() => {
    if (view === "tasks" || alerts !== 0) return;
    setView("tasks");
    if (document.activeElement === document.body) tasksHeading.current?.focus();
  }, [view, alerts, tasksHeading]);
  return [alerts === 0 ? "tasks" : view, setView] as const;
}

/** Tasks and alerts apart: the work people do first, what the system needs a hand with a tab away. */
export function TasksScreen() {
  // Null where they could not be read, with none known of: the tab stands without a count, the way to try again in it.
  const [alerts, setAlerts] = useState<number | null>(0);
  const counted = useCallback((count: number | null) => {
    setAlerts((was) => count ?? (was === 0 ? null : was));
  }, []);
  const [open, setOpen] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useView(alerts, heading);
  const [filter, setFilter] = useState<TaskFilter>(() => filterOf(window.location.search, Object.keys(tasks.groups)));
  const views = needsAHand.views;
  return (
    <div className={styles.board}>
      {alerts !== 0 && (
        <Tabs label={views.label}>
          <TabButton
            current={view === "tasks"}
            onClick={() => {
              setView("tasks");
            }}
          >
            {views.tasks(open)}
            <span className={styles.countRoom}>{views.room(open)}</span>
          </TabButton>
          <TabButton
            current={view === "alerts"}
            onClick={() => {
              setView("alerts");
            }}
          >
            {views.alerts(alerts)}
          </TabButton>
        </Tabs>
      )}
      <div hidden={view !== "alerts"}>
        <NeedsAHand onCount={counted} />
      </div>
      <div className={styles.board} hidden={view === "alerts"}>
        <TaskQueue heading={heading} alerts={alerts ?? 0} onOpen={setOpen} filter={filter} onFilter={setFilter} />
      </div>
    </div>
  );
}
