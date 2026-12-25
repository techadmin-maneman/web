// What ops do with a task on the Tasks board itself (docs/decisions/0092-task-owners.md): take it, give it to
// another member of staff who has signed in to the console, hand it back, and, for the groups ops may close, close it
// with why. Giving it (./AssignTask.tsx) and closing it (./CloseTask.tsx) each ask in a drawer over the task's own.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Refusal } from "@maneman/ui/Refusal";
import { errorText } from "@maneman/web-kit/refusal";
import { Button, RowButton } from "@maneman/ui/Button";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { Suspense, useRef, useState, type RefObject } from "react";
import { type Task, type TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import { closableTask, closeWords } from "./task-closing.ts";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

/** The two drawers, each loaded when first opened, so Today's first load leaves them out. */
const AssignTask = lazyScreen(() => import("./AssignTask.tsx").then((module) => module.AssignTask));
const CloseTask = lazyScreen(() => import("./CloseTask.tsx").then((module) => module.CloseTask));

type Group = TaskGroup["group"];

/** A label every row repeats, with whose it is said to a screen reader. */
const named = (label: string, subject: string) => (
  <>
    {label}
    <VisuallyHidden>{` · ${subject}`}</VisuallyHidden>
  </>
);

/** Which of the task's drawers is open. */
type Open = "none" | "give" | "close";

/** An owner's action at the panel's foot, the size of the steps beside it; each says whose task it is to a screen reader. */
function Act({
  label,
  subject,
  icon,
  onClick,
  actRef,
  opens = false,
}: {
  label: string;
  subject: string;
  icon: string;
  onClick: () => void;
  actRef?: RefObject<HTMLButtonElement | null>;
  /** Whether it opens a drawer. */
  opens?: boolean;
}) {
  return (
    <Button
      ref={actRef}
      variant="secondary"
      size="small"
      icon={icon}
      aria-haspopup={opens ? "dialog" : undefined}
      onClick={onClick}
    >
      {named(label, subject)}
    </Button>
  );
}

interface TaskActionsProps {
  group: Group;
  task: Task;
  /** Who or what the task heads with, which each action names to a screen reader. */
  subject: string;
  owner: string | null;
  /** Who is signed in; null while it is not known, when a task cannot be taken. */
  me: string | null;
  staff: readonly string[];
  mayOwn: boolean;
  closable: boolean;
  onOwner: (owner: string | null) => void;
  onClosed: () => void;
}

export function TaskActions(props: TaskActionsProps) {
  const { group, task, subject, owner, me, staff, mayOwn, closable, onOwner, onClosed } = props;
  const [open, setOpen] = useState<Open>("none");
  const [failed, setFailed] = useState<string | null>(null);
  const [, once] = useOneAtATime();
  const mineButton = useRef<HTMLButtonElement>(null);
  const giveButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closing = closable ? closableTask(task) : null;
  const mine = mayOwn && owner !== null && owner === me;
  const canTake = mayOwn && me !== null && staff.includes(me);
  // Someone to give it to, or, for a task that is someone's, nobody.
  const canGive = mayOwn && (owner !== null || staff.length > 0);

  /** Back to the button that opened a drawer, rather than to the top of the page. */
  const backTo = (button: RefObject<HTMLButtonElement | null>) => {
    setOpen("none");
    requestAnimationFrame(() => button.current?.focus());
  };

  const takeOrHandBack = () =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.setTaskOwner(group, task.id, mine ? null : me);
      if (!answer.ok) {
        setFailed(answer.code);
        return;
      }
      onOwner(answer.body.owner);
      backTo(mineButton);
    });

  return (
    <>
      <span className={shared.ownerActs}>
        {/* Mine, it is handed back; anyone's else, or nobody's, it is taken. */}
        {(mine || canTake) && (
          <Act
            label={mine ? tasks.owner.handBack : tasks.owner.take}
            subject={subject}
            icon={mine ? ACTION_ICONS.userMinus : ACTION_ICONS.handGrab}
            actRef={mineButton}
            onClick={() => void takeOrHandBack()}
          />
        )}
        {canGive && (
          <Act
            label={tasks.owner.give}
            subject={subject}
            icon={ACTION_ICONS.userCheck}
            actRef={giveButton}
            opens
            onClick={() => {
              setFailed(null);
              setOpen("give");
            }}
          />
        )}
        {closing !== null && (
          <Act
            label={closeWords(closing).open}
            subject={subject}
            icon={ACTION_ICONS.circleCheck}
            actRef={closeButton}
            opens
            onClick={() => {
              setFailed(null);
              setOpen("close");
            }}
          />
        )}
      </span>
      <Suspense fallback={null}>
        {open === "give" && (
          <AssignTask
            group={group}
            task={task}
            subject={subject}
            owner={owner}
            me={me}
            staff={staff}
            onOwner={(next) => {
              onOwner(next);
              backTo(giveButton);
            }}
            onClose={() => {
              backTo(giveButton);
            }}
          />
        )}
        {open === "close" && closing !== null && (
          <CloseTask
            as={closing}
            task={task}
            subject={subject}
            onClosed={onClosed}
            onClose={() => {
              backTo(closeButton);
            }}
          />
        )}
      </Suspense>
      {failed !== null && <Refusal inline said={errorText(tasks.owner.errors, { code: failed })} />}
    </>
  );
}

/** A row's one action where the task has no step of its own: taking it, while nobody has it. */
export function TakeButton({
  group,
  task,
  subject,
  owner,
  me,
  staff,
  mayOwn,
  onOwner,
}: {
  group: Group;
  task: Task;
  subject: string;
  owner: string | null;
  me: string | null;
  staff: readonly string[];
  mayOwn: boolean;
  onOwner: (owner: string | null) => void;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  if (owner !== null || !mayOwn || me === null || !staff.includes(me)) return null;
  const take = () =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.setTaskOwner(group, task.id, me);
      if (answer.ok) onOwner(answer.body.owner);
      else setFailed(answer.code);
    });
  return (
    <>
      <RowButton icon={ACTION_ICONS.handGrab} busy={busy} onClick={() => void take()}>
        {named(tasks.owner.take, subject)}
      </RowButton>
      {failed !== null && <Refusal inline said={errorText(tasks.owner.errors, { code: failed })} />}
    </>
  );
}
