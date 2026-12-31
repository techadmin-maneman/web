// A task written by hand's one step (docs/decisions/0302-tasks-written-by-hand.md): marked done, it leaves the board.

import { VERBS } from "@maneman/brand/action-icons";
import { RowButton } from "@maneman/ui/Button";
import { RefusedPress } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { say } from "@maneman/ui/say";
import { SAID } from "@maneman/ui/words";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Task } from "../api.ts";
import { tasks } from "../content.ts";
import type { Act } from "./TaskBar.tsx";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.write;

/** Null once it is done, else why it is not. */
async function markDone(task: Task, onDone: () => void): Promise<string | null> {
  const answer = await tasksApi.markTaskDone(task.id);
  if (!answer.ok) return errorText(copy.errors, answer);
  onDone();
  say({ words: SAID.saved });
  return null;
}

const labelOf = (task: Task) => copy.doneLabel(task.detail ?? copy.done);

/** The same in its drawer's bar. */
export const doneAct = (task: Task, onDone: () => void): Act => ({
  ...{ id: "done", label: copy.done, said: labelOf(task), icon: VERBS.done },
  work: () => markDone(task, onDone),
});

export function StaffTaskDone({ task, onDone }: { readonly task: Task; readonly onDone: () => void }) {
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const mark = () =>
    once(async () => {
      setRefused(null);
      setRefused(await markDone(task, onDone));
    });
  return (
    <>
      <RowButton icon={VERBS.done} busy={busy} aria-label={labelOf(task)} onClick={() => void mark()}>
        {copy.done}
      </RowButton>
      {refused !== null && <RefusedPress row={task.detail ?? undefined} said={refused} again={() => void mark()} />}
    </>
  );
}
