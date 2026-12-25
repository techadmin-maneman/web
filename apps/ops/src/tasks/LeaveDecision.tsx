// A technician's ask for leave, decided from its task's drawer (./TaskDetail.tsx): Approve records the leave as ops
// record it on the technician's page, of the kind asked for or another ops choose; Decline only the decision; either
// way the task leaves the board.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Task, TaskGroup } from "../api.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { LeaveKindField, type LeaveKind } from "../lib/LeaveKind.tsx";
import shared from "./tasks.module.css";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.leave;

export function LeaveDecision(props: { group: TaskGroup["group"]; task: Task; onDecided: () => void }) {
  const mayDecide = useAccess().mayCall("POST /api/leave-requests/{id}/decision");
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  const asked = props.task.facts.group === "leave_request" ? props.task.facts.leave_type : null;
  const [kind, setKind] = useState<LeaveKind>(asked ?? "casual");
  if (props.group !== "leave_request" || !mayDecide) return null;
  const decide = (decision: "approved" | "declined") =>
    once(async () => {
      setRefused(null);
      const answer = await tasksApi.decideLeave(props.task.id, decision, kind);
      if (answer.ok) props.onDecided();
      else setRefused(errorText(copy.errors, answer));
    });
  return (
    <>
      <div className={classes(form.fields, shared.fields)}>
        <LeaveKindField value={kind} onChange={setKind} />
      </div>
      <div className={typeLook("body", shared.cardActions)}>
        <Button
          icon={ACTION_ICONS.circleCheck}
          variant="primary"
          size="small"
          disabled={busy}
          onClick={() => void decide("approved")}
        >
          {busy ? copy.sending : copy.approve}
        </Button>
        <Button
          icon={ACTION_ICONS.circleX}
          variant="secondary"
          size="small"
          disabled={busy}
          onClick={() => void decide("declined")}
        >
          {copy.decline}
        </Button>
        {refused !== null && <Refusal said={refused} />}
      </div>
    </>
  );
}
