// What waits on Tasks for this client, under the head of their page: a row each, ruled in the tone of how late it is,
// with how long it has left, Take it, and the task's own step. Nothing open, nothing is drawn.

import { classes } from "@maneman/ui/classes";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { PanelFailed } from "@maneman/ui/States";
import { useLoad, valueOfLoad } from "@maneman/ui/useLoad";
import { apiNow } from "@maneman/web-kit/clock";
import { useCallback } from "react";
import { type Task, type TaskGroup, type Tasks } from "../api.ts";
import { clients, tasks as taskCopy } from "../content.ts";
import { taskNeed, useAccess, useMayCall, whoami } from "../lib/access.ts";
import { dueRule } from "../lib/due.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { Left } from "../lib/Left.tsx";
import { useIsPhone } from "../lib/media.ts";
import { decidedAt } from "../lib/task-links.ts";
import { clientPath, mayFollow, type ClientTab } from "../route.ts";
import {
  AskStep,
  BookFromTask,
  CallClient,
  DecideLink,
  ownedBy,
  TakeButton,
  subOf,
  useAsked,
  useSaidBeneath,
  without,
  type Acting,
} from "../tasks/index.ts";
import styles from "./clients.module.css";
import { clientsApi } from "./clients-api.ts";

type Group = TaskGroup["group"];

interface OpenTasksProps {
  readonly clientId: string;
  /** The tab of their page that is open. */
  readonly tab: ClientTab;
  readonly name: string;
}

interface Open {
  readonly group: Group;
  readonly task: Task;
}

/** What a change here makes of the client's tasks, until they are next read. */
type OnBoard = (now: Tasks) => Tasks;

const keyOf = (open: Open): string => `${open.group}/${open.task.id}`;

/** Settled by a call from this page, whose Timeline tells of the assistant's own: no way on leads anywhere else. */
const calledFromHere = ({ facts }: Task): boolean =>
  facts.group === "asked_for_person" || facts.group === "told_problem" || facts.group === "call_not_known";

interface StepsProps {
  readonly open: Open;
  readonly name: string;
  readonly acting: Acting;
  /** Where it is decided; undefined where there is no way on to offer. */
  readonly to: string | undefined;
  readonly onRefused: (why: string | null) => void;
}

/** Take it, where nobody has, then the way to where it is decided, the call, or the booking it waits for. */
function Steps({ open, name, acting, to, onRefused }: StepsProps) {
  const { group, task } = open;
  const isOver = acting.asked.stands !== null;
  // Over, they leave their room empty, so nothing before them moves. Keyed, so the one pressed is gone from the page
  // and the keyboard goes on.
  return (
    <span key={String(isOver)} className={classes(styles.taskSteps, isOver && styles.taskOver)}>
      <TakeButton group={group} task={task} subject={name} {...acting} />
      {calledFromHere(task) ? (
        <CallClient task={task} subject={name} primary />
      ) : (
        to !== undefined && <DecideLink group={group} task={task} subject={name} primary />
      )}
      <BookFromTask task={task} subject={name} primary onBooked={acting.onClosed} />
      <AskStep
        {...{ task, me: acting.me, asked: acting.asked, onRefused }}
        subject={name}
        onDecided={acting.onClosed}
      />
    </span>
  );
}

/** What they were told and when, all of which is read before they are called. */
const isTold = (group: Group): boolean => group === "told_booked" || group === "told_moved";

interface TaskProps extends Omit<StepsProps, "onRefused"> {
  readonly now: Date;
}

/** One task; why an answer on it did not go through, or came too late, on a line of its own beneath it. */
function OpenTask({ open, name, acting, now, to }: TaskProps) {
  const { group, task } = open;
  const isPhone = useIsPhone();
  const [beneath, onRefused] = useSaidBeneath({ task, asked: acting.asked, me: acting.me }, (said) => (
    <li className={styles.taskSaid}>{said}</li>
  ));
  // A phone has them on a line of their own, which goes with them.
  const leavesNone = isPhone && acting.asked.stands !== null;
  return (
    <>
      <ListRow
        title={taskCopy.groups[group]}
        meta={subOf(task, now)}
        metaWraps={isTold(group)}
        end={<Left due={task.due} now={now} />}
        endTone="plain"
        endFigure={false}
        rule={dueRule(task.due, now) ?? "attention"}
        to={to}
        action={leavesNone ? undefined : <Steps {...{ open, name, acting, to, onRefused }} />}
      />
      {beneath}
    </>
  );
}

interface ListProps extends OpenTasksProps {
  readonly board: Tasks;
  readonly onBoard: (change: OnBoard) => void;
}

function List({ board, onBoard, clientId, tab, name }: ListProps) {
  const now = new Date(apiNow());
  const access = useAccess();
  const mayCall = useMayCall();
  const [signedIn] = useLoad(whoami);
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as : null;
  const [open, askedOf] = useAsked<Open>(
    board.groups.flatMap((group) => group.tasks.map((task) => ({ group: group.group, task }))),
  );
  if (open.length === 0) return null;
  // A phone leaves a row's actions out: the row itself goes to where the task is decided. The tab already open is no way on.
  const placeOf = (each: Open): string | undefined => {
    if (calledFromHere(each.task)) return undefined;
    const where = decidedAt(each.group, each.task);
    if (where === null || where === clientPath(clientId, tab) || !mayFollow(mayCall, where)) return undefined;
    return where;
  };
  const actingOn = (each: Open): Acting => ({
    me,
    staff: board.staff,
    mayOwn: access.reaches(taskNeed(each.group, "act")),
    asked: askedOf(each),
    closable: false,
    snoozable: board.groups.find((group) => group.group === each.group)?.snoozable ?? false,
    owner: each.task.owner,
    onOwner: (owner) => {
      onBoard((was) => ownedBy(was, each, owner, { me, now }));
    },
    onClosed: () => {
      goOnFrom(() => document.getElementById("content"));
      onBoard((was) => without(was, each, { me, now }));
    },
  });
  return (
    <ListRows label={clients.openTasks.title}>
      {open.map((each) => (
        <OpenTask key={keyOf(each)} open={each} {...{ name, now }} acting={actingOn(each)} to={placeOf(each)} />
      ))}
    </ListRows>
  );
}

function Read(props: OpenTasksProps) {
  const { clientId } = props;
  const load = useCallback(() => clientsApi.clientTasks(clientId), [clientId]);
  const [loaded, retry, setBoard] = useLoad(load);
  const board = valueOfLoad(loaded);
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return board === null ? null : <List board={board} onBoard={setBoard} {...props} />;
}

export function OpenTasks(props: OpenTasksProps) {
  const mayRead = useAccess().mayCall("GET /api/tasks");
  return mayRead ? <Read {...props} /> : null;
}
