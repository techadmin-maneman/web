// A remedy past Care's limit, decided from its task's drawer (./TaskDetail.tsx) by one who may approve it, as a
// technician's leave is (./LeaveDecision.tsx): Approve grants the free visits, Decline grants nothing; either way the
// task leaves the board. Settings' Remedies lists it too, but a decision is never kept only there.

import { VERBS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { useState } from "react";
import type { Task } from "../api.ts";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { AskRemedy } from "../lib/AskRemedy.tsx";
import { typeLook } from "@maneman/ui/type";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import shared from "./tasks.module.css";

const copy = tasks.remedy;

export function RemedyDecision({ task, onDecided }: { task: Task; onDecided: () => void }) {
  const mayDecide = useAccess().mayCall("POST /api/remedies/{id}/approve");
  const [approve, setApprove] = useState<boolean | null>(null);
  if (task.facts.group !== "remedy_approval" || !mayDecide) return null;
  const press = (choice: boolean | null) => () => {
    setApprove(choice);
  };
  return (
    <div className={typeLook("body", shared.cardActions)}>
      <Button variant="primary" size="small" onClick={press(true)}>
        {copy.approve}
      </Button>
      <Button icon={VERBS.decline} variant="secondary" size="small" onClick={press(false)}>
        {copy.decline}
      </Button>
      {approve !== null && (
        <AskRemedy
          {...{ id: task.id, visits: task.facts.visits, approve, errors: copy.errors }}
          onDone={() => {
            setApprove(null);
            onDecided();
            say({ words: SAID.saved });
          }}
          onNo={press(null)}
        />
      )}
    </div>
  );
}
