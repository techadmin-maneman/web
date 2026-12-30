// A task written by hand's one step (docs/decisions/0302-tasks-written-by-hand.md): marked done, it leaves the board.

import { VERBS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { RefusedPress } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Task } from "../api.ts";
import { tasks } from "../content.ts";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.write;

export function StaffTaskDone({
  task,
  onDone,
  primary = false,
}: {
  readonly task: Task;
  readonly onDone: () => void;
  /** The panel's step, a filled button, rather than the row's. */
  readonly primary?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const mark = () =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.markTaskDone(task.id);
      if (!answer.ok) {
        setFailed(answer.code);
        return;
      }
      onDone();
      say({ words: SAID.saved });
    });
  const label = copy.doneLabel(task.detail ?? copy.done);
  return (
    <>
      {primary ? (
        <Button variant="primary" size="small" busy={busy} aria-label={label} onClick={() => void mark()}>
          {copy.done}
        </Button>
      ) : (
        <RowButton icon={VERBS.done} busy={busy} aria-label={label} onClick={() => void mark()}>
          {copy.done}
        </RowButton>
      )}
      {failed !== null && (
        <RefusedPress
          row={task.detail ?? undefined}
          said={errorText(copy.errors, { code: failed })}
          again={() => void mark()}
        />
      )}
    </>
  );
}
