// The Tasks page before its tasks come (./TasksScreen.tsx): the queue's title and what narrows it, or the snoozed list's
// title, which nothing narrows.

import { Panel } from "@maneman/ui/Panel";
import type { Loaded } from "@maneman/ui/useLoad";
import type { RefObject } from "react";
import { tasks } from "../content.ts";
import { PanelWaits } from "../lib/PanelWaits.tsx";
import type { TaskFilter } from "./task-views.ts";
import { TaskFilters } from "./TaskFilters.tsx";

export function QueueWaits(props: {
  readonly view: string;
  readonly loaded: Loaded<unknown>;
  readonly onRetry: () => void;
  readonly heading: RefObject<HTMLHeadingElement | null>;
  readonly filter: TaskFilter;
  readonly onFilter: (filter: TaskFilter) => void;
}) {
  const { loaded } = props;
  const isSnoozed = props.view === "snoozed";
  return (
    <>
      {!isSnoozed && <TaskFilters filter={props.filter} onFilter={props.onFilter} />}
      <Panel
        titleId={isSnoozed ? "snoozed" : "tasks"}
        title={isSnoozed ? tasks.snooze.title : tasks.title}
        headingRef={props.heading}
      >
        {loaded.state !== "loaded" && <PanelWaits loaded={loaded} onRetry={props.onRetry} people />}
      </Panel>
    </>
  );
}
