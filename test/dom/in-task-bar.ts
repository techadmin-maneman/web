// A task's steps, and whose it is, as its drawer's bar draws them (apps/ops/src/tasks/TaskBar.tsx), without the drawer.

import { createElement, type ComponentProps, type ReactElement } from "react";
import { useOwnerActs } from "../../apps/ops/src/tasks/TaskActions.tsx";
import { TaskBar, TaskBarPlace } from "../../apps/ops/src/tasks/TaskBar.tsx";
import { TaskSteps } from "../../apps/ops/src/tasks/TaskSteps.tsx";

type Steps = ComponentProps<typeof TaskSteps>;

export const taskSteps = (task: Steps["task"], subject: string, onDone: () => void): ReactElement =>
  createElement(TaskBarPlace, {
    subject,
    children: createElement(TaskSteps, { group: task.facts.group, task, subject, mayAct: true, onDone }),
  });

/** What the drawer's bar has at its left: taking the task, giving it and closing it. */
export function OwnerBar(props: Parameters<typeof useOwnerActs>[0]): ReactElement {
  const { acts, under } = useOwnerActs(props);
  return createElement(TaskBarPlace, {
    subject: props.subject,
    left: acts,
    children: [createElement(TaskBar, { key: "bar" }), under],
  });
}
