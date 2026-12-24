// A task's one action on its row on Tasks: whether a number is called, the way to where it is decided, the booking or the call that does it, Mark
// done for one written by hand, or else taking it while nobody has it. What else is done on a task is in its drawer (./TaskDetail.tsx).

import { isWrittenTask } from "@rules/policy/tasks.ts";
import { StaffTaskDone } from "./StaffTaskDone.tsx";
import { tasks } from "../content.ts";
import { useAccess, useMayCall } from "../lib/access.ts";
import { decidedAt } from "../lib/task-links.ts";
import { mayFollow } from "../route.ts";
import { AskStep, useMayDecide } from "./AskStep.tsx";
import { AboutALead } from "./AboutALead.tsx";
import { BookFromTask, booksFrom } from "./BookFromTask.tsx";
import { CallClient, callsFrom } from "./CallClient.tsx";
import { TakeButton } from "./TaskActions.tsx";
import { DecideLink } from "./DecideLink.tsx";
import type { Acting } from "./TaskDetail.tsx";
import type { Row } from "./task-views.ts";

interface StepProps {
  readonly row: Row;
  readonly subject: string;
  readonly acting: Acting;
  readonly onBooked: (row: Row) => void;
  /** Why an answer to a call did not go through, for the line beneath the row (./AskStep.tsx). */
  readonly onRefused: (why: string | null) => void;
}

/** The row's one action: the way to where it is decided, the booking or the call that does it, or else taking it. */
export const RowStep = (props: StepProps) => (
  <AboutALead group={props.row.group}>
    <Step {...props} />
  </AboutALead>
);

function Step({ row, subject, acting, onBooked, onRefused }: StepProps) {
  const mayCall = useMayCall();
  const mayBook = useAccess().mayCall("POST /api/visits");
  const { group, task } = row;
  const mayDecide = useMayDecide(task);
  if (mayDecide)
    return (
      <AskStep
        {...{ task, subject, onRefused }}
        me={acting.me}
        asked={acting.asked}
        onDecided={() => {
          onBooked(row);
        }}
      />
    );
  if (isWrittenTask(group))
    return !acting.mayOwn ? null : (
      <StaffTaskDone
        task={task}
        onDone={() => {
          onBooked(row);
        }}
      />
    );
  const where = decidedAt(group, task);
  if (where !== null && tasks.decide[group] !== undefined && mayFollow(mayCall, where))
    return <DecideLink group={group} task={task} subject={subject} />;
  if (mayBook && booksFrom(task))
    return (
      <BookFromTask
        task={task}
        subject={subject}
        onBooked={() => {
          onBooked(row);
        }}
      />
    );
  if (callsFrom(task) !== null) return <CallClient task={task} subject={subject} />;
  return <TakeButton group={group} task={task} subject={subject} {...acting} />;
}
