// What waits on Tasks for this client, under the head of their page: a row each, ruled in the tone of how late it is,
// with how long it has left, Take it, and the task's own step. Nothing open, nothing is drawn.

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
import { decidedAt } from "../lib/task-links.ts";
import { mayFollow } from "../route.ts";
import {
  AskStep,
  BookFromTask,
  CallClient,
  DecideLink,
  ownedBy,
  TakeButton,
  subOf,
  useAsked,
  without,
  type Acting,
} from "../tasks/index.ts";
import styles from "./clients.module.css";
import { clientsApi } from "./clients-api.ts";

type Group = TaskGroup["group"];

interface Open {
  readonly group: Group;
  readonly task: Task;
}

/** What a change here makes of the client's tasks, until they are next read. */
type OnBoard = (now: Tasks) => Tasks;

const keyOf = (open: Open): string => `${open.group}/${open.task.id}`;

/** Settled by a call from this page, whose Timeline tells of the assistant's own: no way on leads anywhere else. */
const calledFromHere = ({ facts }: Task): boolean =>
  facts.group === "asked_for_person" || facts.group === "call_not_known";

/** Take it, where nobody has, then the way to where it is decided, the call, or the booking it waits for. */
function Steps({ open, name, acting }: { open: Open; name: string; acting: Acting }) {
  const { group, task } = open;
  return (
    <span className={styles.taskSteps}>
      <TakeButton group={group} task={task} subject={name} {...acting} />
      {calledFromHere(task) ? (
        <CallClient task={task} subject={name} primary />
      ) : (
        <DecideLink group={group} task={task} subject={name} primary />
      )}
      <BookFromTask task={task} subject={name} primary onBooked={acting.onClosed} />
      <AskStep {...{ task, me: acting.me, asked: acting.asked }} subject={name} onDecided={acting.onClosed} beside />
    </span>
  );
}

function List({ board, onBoard, name }: { board: Tasks; onBoard: (change: OnBoard) => void; name: string }) {
  const now = new Date(apiNow());
  const access = useAccess();
  const mayCall = useMayCall();
  const [signedIn] = useLoad(whoami);
  const me = signedIn.state === "loaded" ? signedIn.value.signed_in_as : null;
  const [open, askedOf] = useAsked<Open>(
    board.groups.flatMap((group) => group.tasks.map((task) => ({ group: group.group, task }))),
  );
  if (open.length === 0) return null;
  // A phone leaves a row's actions out: the row itself goes to where the task is decided.
  const placeOf = (each: Open): string | undefined => {
    if (calledFromHere(each.task)) return undefined;
    const where = decidedAt(each.group, each.task);
    return where !== null && mayFollow(mayCall, where) ? where : undefined;
  };
  const actingOn = (each: Open): Acting => ({
    me,
    staff: board.staff,
    mayOwn: askedOf(each).stands === null && access.reaches(taskNeed(each.group, "act")),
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
        <ListRow
          key={keyOf(each)}
          title={taskCopy.groups[each.group]}
          meta={subOf(each.task, now)}
          end={<Left due={each.task.due} now={now} />}
          endTone="plain"
          rule={dueRule(each.task.due, now) ?? "attention"}
          to={placeOf(each)}
          action={<Steps open={each} name={name} acting={actingOn(each)} />}
        />
      ))}
    </ListRows>
  );
}

function Read({ clientId, name }: { clientId: string; name: string }) {
  const load = useCallback(() => clientsApi.clientTasks(clientId), [clientId]);
  const [loaded, retry, setBoard] = useLoad(load);
  const board = valueOfLoad(loaded);
  if (loaded.state === "failed") return <PanelFailed onRetry={retry} requestId={loaded.requestId} />;
  return board === null ? null : <List board={board} onBoard={setBoard} name={name} />;
}

export function OpenTasks({ clientId, name }: { clientId: string; name: string }) {
  const mayRead = useAccess().mayCall("GET /api/tasks");
  return mayRead ? <Read clientId={clientId} name={name} /> : null;
}
