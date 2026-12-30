// A remedy past Care's limit, decided from its task's drawer (./TaskDetail.tsx) by one who may approve it, as a
// technician's leave is (./LeaveDecision.tsx): Approve grants the free visits, Decline grants nothing; either way the
// task leaves the board. Settings' Remedies lists it too, but a decision is never kept only there.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { api, type Task, type TaskGroup } from "../api.ts";
import { RefusedPress } from "@maneman/ui/Refusal";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { subjectOf } from "../lib/task-links.ts";
import { typeLook } from "@maneman/ui/type";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import shared from "./tasks.module.css";

const copy = tasks.remedy;

export function RemedyDecision(props: { group: TaskGroup["group"]; task: Task; onDecided: () => void }) {
  const mayDecide = useAccess().mayCall("POST /api/remedies/{id}/approve");
  const [busy, once] = useOneAtATime();
  const pressed = usePressed(busy);
  const [refused, setRefused] = useState<{ readonly said: string; readonly approve: boolean } | null>(null);
  if (props.group !== "remedy_approval" || !mayDecide) return null;
  const decide = (approve: boolean) =>
    once(async () => {
      setRefused(null);
      const answer = await api.decideRemedy(props.task.id, approve);
      if (!answer.ok) {
        setRefused({ said: errorText(copy.errors, answer), approve });
        return;
      }
      props.onDecided();
      say({ words: SAID.saved });
    });
  return (
    <div className={typeLook("body", shared.cardActions)}>
      <Button variant="primary" size="small" busyLabel={copy.sending} {...pressed("approve", () => decide(true))}>
        {copy.approve}
      </Button>
      <Button icon={VERBS.decline} variant="secondary" size="small" {...pressed("decline", () => decide(false))}>
        {copy.decline}
      </Button>
      {refused !== null && (
        <RefusedPress
          row={subjectOf(props.group, props.task)}
          said={refused.said}
          again={() => void decide(refused.approve)}
        />
      )}
    </div>
  );
}
