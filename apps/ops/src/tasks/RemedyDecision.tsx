// A remedy past Care's limit, decided from its task's drawer (./TaskDetail.tsx) by one who may approve it, as a
// technician's leave is (./LeaveDecision.tsx): Approve grants the free visits, Decline grants nothing; either way the
// task leaves the board. Settings' Remedies lists it too, but a decision is never kept only there.

import { VERBS } from "@maneman/brand/action-icons";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { useState } from "react";
import type { Task } from "../api.ts";
import { tasks } from "../content.ts";
import { useAccess } from "../lib/access.ts";
import { AskRemedy } from "../lib/AskRemedy.tsx";
import { TaskBar, type Act } from "./TaskBar.tsx";

const copy = tasks.remedy;

interface Props {
  readonly task: Task;
  readonly visits: number;
  readonly way: readonly Act[];
  readonly onDecided: () => void;
}

export function RemedyDecision({ task, visits, way, onDecided }: Props) {
  const mayDecide = useAccess().mayCall("POST /api/remedies/{id}/approve");
  const [approve, setApprove] = useState<boolean | null>(null);
  if (!mayDecide) return <TaskBar acts={way} />;
  const press = (choice: boolean | null) => () => {
    setApprove(choice);
  };
  return (
    <>
      <TaskBar
        no={{ id: "decline", label: copy.decline, icon: VERBS.decline, opens: press(false) }}
        acts={[...way, { id: "approve", label: copy.approve, icon: VERBS.approve, opens: press(true) }]}
      />
      {approve !== null && (
        <AskRemedy
          {...{ id: task.id, visits, approve, errors: copy.errors }}
          onDone={() => {
            setApprove(null);
            onDecided();
            say({ words: SAID.saved });
          }}
          onNo={press(null)}
        />
      )}
    </>
  );
}
