// A technician's ask for leave, decided from its task's drawer (./TaskDetail.tsx): Approve records the leave as ops
// record it on the technician's page, of the kind asked for or another ops choose; Decline only the decision; either
// way the task leaves the board.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Task, TaskGroup } from "../api.ts";
import { RefusedPress } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { tasks } from "../content.ts";
import { subjectOf } from "../lib/task-links.ts";
import { useAccess } from "../lib/access.ts";
import { LeaveKindField, type LeaveKind } from "../lib/LeaveKind.tsx";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.leave;

type Decision = "approved" | "declined";

export function LeaveDecision(props: { group: TaskGroup["group"]; task: Task; onDecided: () => void }) {
  const mayDecide = useAccess().mayCall("POST /api/leave-requests/{id}/decision");
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);
  const [refused, setRefused] = useState<{ readonly said: string; readonly decision: Decision } | null>(null);
  const asked = props.task.facts.group === "leave_request" ? props.task.facts.leave_type : null;
  const [kind, setKind] = useState<LeaveKind>(asked ?? "casual");
  if (props.group !== "leave_request" || !mayDecide) return null;
  const decide = (decision: Decision) =>
    once(async () => {
      setRefused(null);
      const answer = await tasksApi.decideLeave(props.task.id, decision, kind);
      if (!answer.ok) {
        setRefused({ said: errorText(copy.errors, answer), decision });
        return;
      }
      props.onDecided();
      say({ words: SAID.saved });
    });
  return (
    <>
      <div className={classes(form.fields, shared.fields)}>
        <LeaveKindField value={kind} onChange={setKind} />
      </div>
      <div className={typeLook("body", shared.cardActions)}>
        <Button
          variant="primary"
          size="small"
          busyLabel={copy.sending}
          {...pressed("approve", () => decide("approved"))}
        >
          {copy.approve}
        </Button>
        <Button icon={VERBS.decline} variant="secondary" size="small" {...pressed("decline", () => decide("declined"))}>
          {copy.decline}
        </Button>
        {refused !== null && (
          <RefusedPress
            row={subjectOf(props.group, props.task)}
            said={refused.said}
            again={() => void decide(refused.decision)}
          />
        )}
      </div>
    </>
  );
}
