// A task snoozed from its drawer until 10 am tomorrow (docs/decisions/0303-snoozing-a-task.md): it leaves the board until
// then, and the page says so.

import { VERBS } from "@maneman/brand/action-icons";
import { errorText } from "@maneman/web-kit/refusal";
import type { Task, TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import type { Act } from "./TaskBar.tsx";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.snooze;

/** `onSnoozed`: until when. */
export const snoozeAct = (group: TaskGroup["group"], task: Task, onSnoozed: (until: string) => void): Act => ({
  ...{ id: "snooze", label: copy.button, icon: VERBS.snooze },
  work: async () => {
    const answer = await tasksApi.snoozeTask(group, task.id);
    if (!answer.ok) return errorText(copy.errors, answer);
    onSnoozed(answer.body.until);
    return null;
  },
});
