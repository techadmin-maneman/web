// A technician's ask for leave, decided from its task's drawer (./TaskDetail.tsx): Approve records the leave as ops
// record it on the technician's page, of the kind asked for or another ops choose; Decline only the decision; either
// way the task leaves the board. One who only sees it reads the kind asked for among its facts.

import { VERBS } from "@maneman/brand/action-icons";
import { classes } from "@maneman/ui/classes";
import form from "@maneman/ui/forms.module.css";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Task } from "../api.ts";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { LeaveKindField, type LeaveKind } from "../lib/LeaveKind.tsx";
import { TaskBar, type Act } from "./TaskBar.tsx";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.leave;

type Decision = "approved" | "declined";

export const useMayDecideLeave = () => useAccess().mayCall("POST /api/leave-requests/{id}/decision");

export function LeaveDecision(props: { task: Task; way: readonly Act[]; onDecided: () => void }) {
  const mayDecide = useMayDecideLeave();
  const asked = props.task.facts.group === "leave_request" ? props.task.facts.leave_type : null;
  const [kind, setKind] = useState<LeaveKind>(asked ?? "casual");
  if (!mayDecide) return <TaskBar acts={props.way} />;
  const decide = (decision: Decision) => async () => {
    const answer = await tasksApi.decideLeave(props.task.id, decision, kind);
    if (!answer.ok) return errorText(copy.errors, answer);
    props.onDecided();
    say({ words: SAID.saved });
    return null;
  };
  const sending = { busyLabel: copy.sending } as const;
  return (
    <>
      <div className={classes(form.fields, shared.fields)}>
        <LeaveKindField value={kind} onChange={setKind} />
      </div>
      <TaskBar
        no={{ id: "decline", label: copy.decline, icon: VERBS.decline, ...sending, work: decide("declined") }}
        acts={[
          ...props.way,
          { id: "approve", label: copy.approve, icon: VERBS.approve, ...sending, work: decide("approved") },
        ]}
      />
    </>
  );
}
