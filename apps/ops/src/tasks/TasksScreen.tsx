// Tasks (ADR 0227): one table of every task the person's access reaches, the longest overdue first, narrowed to their
// own, nobody's or the overdue, one kind or a client; those snoozed (./SnoozedTasks.tsx) and the alerts a tab away. A
// task is a row in a queue the database keeps (src/policy/tasks.ts), so it leaves when that row is decided. A row opens
// its drawer (./TaskDetail.tsx) and ends with its step (./RowStep.tsx); on a phone the rows are a list.

import { isFocusFree } from "@maneman/ui/arrival";
import { VERBS } from "@maneman/brand/action-icons";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { keepAddress } from "@maneman/ui/page-address";
import { Panel } from "@maneman/ui/Panel";
import { useRowSelection } from "@maneman/ui/useRowSelection";
import { TabList, TabPanel } from "@maneman/ui/Tabs";
import { IconButton } from "@maneman/ui/IconButton";
import { Toast } from "@maneman/ui/Toast";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { WholeWords } from "@maneman/ui/WholeWords";
import { apiNow } from "@maneman/web-kit/clock";
import { dotted } from "@maneman/web-kit/kept-whole";
import { dayTime } from "@maneman/web-kit/plain-date";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { api, type Tasks } from "../api.ts";
import { needsAHand, tasks } from "../content.ts";
import { useHeaderSub, SUB_WAITS } from "../frame/PageHead.tsx";
import { CLOSING_A_REFUND_FOR_LESS, taskNeed, useAccess, whoami } from "../lib/access.ts";
import { dueRule } from "../lib/due.ts";
import { Left } from "../lib/Left.tsx";
import { useIsPhone } from "../lib/media.ts";
import { subjectOf } from "../lib/task-links.ts";
import { useCity } from "../lib/city.ts";
import { readTasks } from "../lib/waiting.ts";
import { DoneTasks } from "./DoneTasks.tsx";
import { NeedsAHand } from "./NeedsAHand.tsx";
import { QueueWaits } from "./QueueWaits.tsx";
import { SnoozedTasks, type SnoozedTask } from "./SnoozedTasks.tsx";
import { BulkActions } from "./BulkActions.tsx";
import { AskStep, useAsked, type Asked } from "./AskStep.tsx";
import { keyOf, TaskTable, type Listed } from "./TaskTable.tsx";
import { TaskDrawer, type Acting } from "./TaskDetail.tsx";
import { TaskFilters } from "./TaskFilters.tsx";
import { WriteTask } from "./WriteTask.tsx";
import {
  awake,
  filterOf,
  narrowed,
  NO_FILTER,
  ownedBy,
  rowsIn,
  snoozedUntil,
  viewCounts,
  without,
  type Row,
  type TaskFilter,
} from "./task-views.ts";
import { besideWhomOf } from "./task-subs.ts";
import { typeLook } from "@maneman/ui/type";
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
      {props.truncated && <p className={typeLook("body", styles.note)}>{tasks.truncated}</p>}
      {(props.lapsed > 0 || props.shown) && (
        <p className={typeLook("body", styles.note)}>
          {props.shown ? null : <>{tasks.lapsed(props.lapsed)} </>}
          <IconButton
            size="small"
            d={props.shown ? VERBS.hide : VERBS.show}
            label={props.shown ? tasks.hideLapsed : tasks.showLapsed}
            onClick={props.onToggle}
          />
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

function TaskList({ rows, now, onOpen, onBooked, actingOn }: Listed) {
  return (
    <ListRows inPanel>
      {rows.map((row) => {
        const subject = subjectOf(row.group, row.task);
        const sub = besideWhomOf(row.task, now);
        return (
          <ListRow
            key={keyOf(row)}
            title={tasks.groups[row.group]}
            meta={<WholeWords text={dotted(subject, sub)} />}
            end={<Left due={row.task.due} now={now} />}
            endTone="plain"
            endFigure={false}
            rule={dueRule(row.task.due, now)}
            onClick={() => {
              onOpen(row);
            }}
            action={
              row.group === "call_this_number" ? (
                <AskStep
                  {...{ subject, task: row.task }}
                  me={actingOn(row).me}
                  asked={actingOn(row).asked}
                  onDecided={() => {
                    onBooked(row);
                  }}
                />
              ) : undefined
            }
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
      <IconButton
        size="small"
        d={all ? VERBS.showFewer : VERBS.showMore}
        label={all ? tasks.fewer : tasks.more(found - SHOWN_FIRST)}
        onClick={() => {
          onToggle(!all);
        }}
      />
    </p>
  );
}

/**
 * How many are open and how many of those overdue, beside the page's title; and how many are open and how many snoozed,
 * told to the page for its tabs. Nothing is said of a board not read.
 */
function useCounts(of: {
  readonly board: Tasks | null;
  readonly alerts: number;
  readonly me: string | null;
  readonly now: Date;
  readonly onOpen: (count: number) => void;
  readonly onSnoozed: (count: number) => void;
}) {
  const { board, me, now, onOpen, onSnoozed } = of;
  const counts = board === null ? null : viewCounts(board.groups, { filter: NO_FILTER, me, now });
  const open = counts?.all ?? null;
  const snoozed = board?.snoozed.length ?? null;
  useHeaderSub(counts === null ? SUB_WAITS : tasks.openWithAlerts(counts.all, counts.overdue, of.alerts));
  useEffect(() => {
    if (open !== null) onOpen(open);
  }, [open, onOpen]);
  useEffect(() => {
    if (snoozed !== null) onSnoozed(snoozed);
  }, [snoozed, onSnoozed]);
}

/** The page's tabs. */
type View = "tasks" | "snoozed" | "done" | "alerts";

/**
 * What the queue is given: the tab open, the alerts counted beside it, where to say how many are open and how many
 * snoozed, and what it is narrowed to.
 */
interface QueueProps {
  readonly view: View;
  readonly heading: RefObject<HTMLHeadingElement | null>;
  readonly alerts: number;
  readonly onOpen: (count: number) => void;
  readonly onSnoozed: (count: number) => void;
  readonly filter: TaskFilter;
  readonly onFilter: (filter: TaskFilter) => void;
}

/** "Tue 24 Nov, 10:00 am": when a snoozed task comes back. */
const untilWords = (until: string): string => dayTime(until);

/** What a person may do to each row, and what follows: its owner changed, it closed, or it snoozed. */
function actingOnRows(on: {
  me: string | null;
  board: Tasks;
  access: ReturnType<typeof useAccess>;
  askedOf: (row: Row) => Asked;
  onOwner: (row: Row, owner: string | null) => void;
  onClosed: (row: Row) => void;
  onSnoozed: (row: Row, until: string) => void;
}) {
  // Pressed too late, a call waits for nobody: it is no one's to take, choose or snooze.
  const isOver = (row: Row) => on.askedOf(row).stands !== null;
  return (row: Row): Acting => ({
    me: on.me,
    staff: on.board.staff,
    asked: on.askedOf(row),
    mayOwn: !isOver(row) && on.access.reaches(taskNeed(row.group, "act")),
    closable:
      (on.board.groups.find((group) => group.group === row.group)?.closable ?? false) &&
      on.access.mayCall("POST /api/tasks/{group}/{id}/close") &&
      (row.group !== "payment_to_refund" || on.access.reaches(CLOSING_A_REFUND_FOR_LESS)),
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

/** What is said once a task is snoozed, or back from it, each said anew. */
function useSnoozeSaid() {
  const [said, setSaid] = useState<{ readonly words: string; readonly count: number } | null>(null);
  const say = (words: string) => {
    setSaid((was) => ({ words, count: (was?.count ?? 0) + 1 }));
  };
  return [said !== null && <Toast key={said.count}>{said.words}</Toast>, say] as const;
}

/** The tasks found, the first fifty or all of them, with what narrows them above, and what is done to those chosen. */
function OnTheList(props: {
  readonly heading: QueueProps["heading"];
  readonly found: readonly Row[];
  /** Nothing waits at all, narrowed or not: the queue is worked through. */
  readonly cleared: boolean;
  /** What the list draws, but its rows and the boxes to choose them. */
  readonly listed: Omit<Listed, "rows" | "selection">;
  /** What stands between the filters and the list: what the board leaves out. */
  readonly notes: ReactNode;
}) {
  const { found, listed } = props;
  const phone = useIsPhone();
  const [all, setAll] = useState(false);
  const rows = all ? found : found.slice(0, SHOWN_FIRST);
  const selection = useRowSelection(rows.map(keyOf));
  // A row is chosen only where the person may change whose it is, or close it.
  const chooses = !phone && rows.some((row) => listed.actingOn(row).mayOwn || listed.actingOn(row).closable);
  const chosen = rows.filter((row) => selection.selected.has(keyOf(row)));
  const shown = { ...listed, rows, selection: chooses ? selection : null };
  return (
    <>
      {props.notes}
      {chooses && (
        <BulkActions rows={chosen} actingOn={listed.actingOn} onClear={selection.clear} onKeep={selection.only} />
      )}
      <Panel titleId="tasks" title={tasks.title} headingRef={props.heading}>
        {found.length === 0 && <EmptyState look="panel" done={props.cleared} line={tasks.empty} />}
        {found.length > 0 && (phone ? <TaskList {...shown} /> : <TaskTable {...shown} />)}
        <MoreRows found={found.length} all={all} onToggle={setAll} />
      </Panel>
    </>
  );
}

function TaskQueue({ view, heading, alerts, onOpen, onSnoozed, filter, onFilter }: QueueProps) {
  const { loaded, retry, change, lapsed } = useBoard();
  const [signedIn] = useLoad(whoami);
  const access = useAccess();
  const [opened, setOpened] = useState<string | null>(null);
  const [snoozeSaid, saySnooze] = useSnoozeSaid();
  const board = valueOfLoad(loaded);
  const now = new Date(apiNow());
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as : null;
  const [rows, askedOf] = useAsked(rowsOf(board));
  useCounts({ board, alerts, me, now, onOpen, onSnoozed });

  if (board === null || loaded.state !== "loaded") {
    return <QueueWaits {...{ view, loaded, heading, filter, onFilter }} onRetry={retry} />;
  }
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
    askedOf,
    onOwner: (row, owner) => {
      change((was) => ownedBy(was, row, owner, { me, now }));
    },
    onClosed: closeRow,
    onSnoozed: (row, until) => {
      closeRow(row);
      change((was) => snoozedUntil(was, row, { until, by: me }));
      saySnooze(tasks.snooze.done(untilWords(until)));
    },
  });
  const onBack = (woken: SnoozedTask) => {
    change((was) => awake(was, woken));
    saySnooze(tasks.snooze.woken);
  };
  const openThis = (row: Row) => {
    setOpened(keyOf(row));
  };
  const notes = (
    <>
      <TaskFilters filter={filter} counts={viewCounts(board.groups, { filter, me, now })} onFilter={onFilter} />
      <BoardNotes truncated={board.truncated} lapsed={board.lapsed} shown={lapsed.shown} onToggle={lapsed.toggle} />
    </>
  );
  return (
    <>
      <WriteTask me={me} staff={board.staff} />
      {snoozeSaid}
      {view === "snoozed" ? (
        <SnoozedTasks snoozed={board.snoozed} me={me} now={now} onBack={onBack} />
      ) : (
        <OnTheList
          heading={heading}
          found={narrowed(rows, filter, me, now)}
          cleared={rows.length === 0}
          listed={{ now, actingOn, onOpen: openThis, onBooked: closeRow }}
          notes={notes}
        />
      )}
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

/** The tab the address names, so the page opened again, as after a task found gone, is still on those snoozed or done. */
const TAB = "tab";
const NAMED_TABS: readonly View[] = ["snoozed", "done"];

function keepTab(view: View): void {
  const address = new URL(window.location.href);
  if (NAMED_TABS.includes(view)) address.searchParams.set(TAB, view);
  else address.searchParams.delete(TAB);
  keepAddress(address.pathname + address.search + address.hash);
}

const tabHere = (): View =>
  NAMED_TABS.find((view) => view === new URLSearchParams(window.location.search).get(TAB)) ?? "tasks";

/**
 * Which tab is open. The last alert gone takes its tab with it: the tasks are opened, so an alert raised later
 * does not take them away, and the keyboard goes to their heading where it was left with nothing.
 */
function useView(alerts: number | null, tasksHeading: RefObject<HTMLHeadingElement | null>) {
  const [view, show] = useState<View>(tabHere);
  const setView = useCallback((next: View) => {
    keepTab(next);
    show(next);
  }, []);
  useEffect(() => {
    if (view !== "alerts" || alerts !== 0) return;
    setView("tasks");
    if (isFocusFree()) tasksHeading.current?.focus();
  }, [view, alerts, tasksHeading, setView]);
  return [alerts === 0 && view === "alerts" ? "tasks" : view, setView] as const;
}

/** A tab's words, and the room its count of two figures will take, so the tab beside it stays as the count comes. */
function Counted({
  words,
  count,
}: {
  readonly words: (count: number | null) => string;
  readonly count: number | null;
}) {
  return (
    // One run of words: a tab lays its parts side by side, which would drop the space before the count.
    <span>
      {words(count)}
      <span className={styles.countRoom}>{needsAHand.views.room(count)}</span>
    </span>
  );
}

/** The work people do first; those of it snoozed a tab away, and what the system needs a hand with, while it does. */
export function TasksScreen() {
  // Null where they could not be read, with none known of: the tab stands without a count, the way to try again in it.
  const [alerts, setAlerts] = useState<number | null>(0);
  const counted = useCallback((count: number | null) => {
    setAlerts((was) => count ?? (was === 0 ? null : was));
  }, []);
  const [open, setOpen] = useState<number | null>(null);
  const [snoozed, setSnoozed] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [view, setView] = useView(alerts, heading);
  const [filter, setFilter] = useState<TaskFilter>(() => filterOf(window.location.search, Object.keys(tasks.groups)));
  const views = needsAHand.views;
  const tabs: readonly (readonly [View, ReactNode])[] = [
    ["tasks", <Counted key="tasks" words={views.tasks} count={open} />],
    ["snoozed", <Counted key="snoozed" words={views.snoozed} count={snoozed} />],
    ["done", views.done],
    ...(alerts === 0 ? [] : [["alerts", views.alerts(alerts)] as const]),
  ];
  return (
    <div className={styles.board}>
      <TabList name="tasks" label={views.label} tabs={tabs} value={view} onChange={setView} />
      <TabPanel name="tasks" tab="alerts" hidden={view !== "alerts"}>
        <NeedsAHand onCount={counted} />
      </TabPanel>
      {view === "done" && (
        <TabPanel name="tasks" tab="done">
          <DoneTasks />
        </TabPanel>
      )}
      {/* The tasks and those snoozed are one list, read once. */}
      <TabPanel
        name="tasks"
        tab={view === "snoozed" ? "snoozed" : "tasks"}
        className={styles.board}
        hidden={view === "alerts" || view === "done"}
      >
        <TaskQueue
          view={view}
          heading={heading}
          alerts={alerts ?? 0}
          onOpen={setOpen}
          onSnoozed={setSnoozed}
          filter={filter}
          onFilter={setFilter}
        />
      </TabPanel>
    </div>
  );
}
