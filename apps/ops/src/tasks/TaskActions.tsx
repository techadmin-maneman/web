// What ops do with a task on the Tasks board itself (docs/decisions/0092-task-owners.md): take it, give it to
// another member of staff who has signed in to the console, hand it back, and, for the groups ops may close, close it
// with why. Giving it (./AssignTask.tsx) and closing it (./CloseTask.tsx) are each a step of
// the task's drawer.

import { VERBS } from "@maneman/brand/action-icons";
import { RefusedPress } from "@maneman/ui/Refusal";
import { errorText } from "@maneman/web-kit/refusal";
import { RowButton } from "@maneman/ui/Button";
import { lazyScreen } from "@maneman/ui/lazyScreen";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { Suspense, useState, type ReactNode } from "react";
import { type Task, type TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import { closableTask, closeWords } from "./task-closing.ts";
import type { Act } from "./TaskBar.tsx";
import { tasksApi } from "./tasks-api.ts";

/** The two steps, each loaded when first opened, so Today's first load leaves them out. */
const AssignTask = lazyScreen(() => import("./AssignTask.tsx").then((module) => module.AssignTask));
const CloseTask = lazyScreen(() => import("./CloseTask.tsx").then((module) => module.CloseTask));

type Group = TaskGroup["group"];

/** Which of the task's steps is open. */
type Open = "none" | "give" | "close";

interface OwnerActsProps {
  readonly group: Group;
  readonly task: Task;
  /** Who or what the task heads with, which each action names to a screen reader. */
  readonly subject: string;
  readonly owner: string | null;
  /** Who is signed in; null while it is not known, when a task cannot be taken. */
  readonly me: string | null;
  readonly staff: readonly string[];
  readonly mayOwn: boolean;
  readonly closable: boolean;
  readonly onOwner: (owner: string | null) => void;
  readonly onClosed: () => void;
}

/**
 * Sends whose the task is to be: null once it is, else why it is not. A lead's task its Growth owner has stays theirs as
 * it is handed back, and nothing is said.
 */
async function sendOwner(
  { group, task, owner: was, onOwner }: Pick<OwnerActsProps, "group" | "task" | "owner" | "onOwner">,
  owner: string | null,
): Promise<string | null> {
  const answer = await tasksApi.setTaskOwner(group, task.id, owner, was);
  if (!answer.ok) return errorText(tasks.owner.errors, answer);
  onOwner(answer.body.owner);
  if (answer.body.owner !== was) say({ words: SAID.saved });
  return null;
}

/** What its drawer's bar has at its left, each for one who may; and the step open. */
export function useOwnerActs(props: OwnerActsProps): { readonly acts: readonly Act[]; readonly under: ReactNode } {
  const { group, task, subject, owner, me, staff, mayOwn } = props;
  const [open, setOpen] = useState<Open>("none");
  const closing = props.closable ? closableTask(task) : null;
  const mine = mayOwn && owner !== null && owner === me;
  const canTake = mayOwn && me !== null && staff.includes(me);
  // Someone to give it to, or, for a task that is someone's, nobody.
  const canGive = mayOwn && (owner !== null || staff.length > 0);
  const acts: Act[] = [];
  const opens = (step: Open) => () => {
    setOpen(step);
  };
  // Mine, it is handed back; anyone's else, or nobody's, it is taken.
  if (mine || canTake) {
    acts.push({
      ...{ id: "own", isNamed: true, work: () => sendOwner(props, mine ? null : me) },
      ...(mine ? { label: tasks.owner.handBack, icon: VERBS.handBack } : { label: tasks.owner.take, icon: VERBS.take }),
    });
  }
  if (canGive)
    acts.push({ id: "give", label: tasks.owner.give, icon: VERBS.assign, isNamed: true, opens: opens("give") });
  if (closing !== null)
    acts.push({ id: "close", label: closeWords(closing).open, icon: VERBS.done, isNamed: true, opens: opens("close") });
  const under = (
    <Suspense fallback={null}>
      {open === "give" && (
        <AssignTask {...{ group, task, subject, owner, me, staff }} onOwner={props.onOwner} onClose={opens("none")} />
      )}
      {open === "close" && closing !== null && (
        <CloseTask as={closing} {...{ task, subject }} onClosed={props.onClosed} onClose={opens("none")} />
      )}
    </Suspense>
  );
  return { acts, under };
}

/** A row's one action where the task has no step of its own: taking it, while nobody has it. */
export function TakeButton(
  props: Pick<OwnerActsProps, "group" | "task" | "subject" | "owner" | "me" | "staff" | "mayOwn" | "onOwner">,
) {
  const { subject, me } = props;
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  if (props.owner !== null || !props.mayOwn || me === null || !props.staff.includes(me)) return null;
  const take = () =>
    once(async () => {
      setRefused(null);
      setRefused(await sendOwner(props, me));
    });
  return (
    <>
      <RowButton icon={VERBS.take} busy={busy} onClick={() => void take()}>
        {tasks.owner.take}
        <VisuallyHidden>{` · ${subject}`}</VisuallyHidden>
      </RowButton>
      {refused !== null && <RefusedPress row={subject} said={refused} again={() => void take()} />}
    </>
  );
}
