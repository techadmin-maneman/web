// The counts by where each stands: to count, waiting for a sign-off, or done, a chip each, as Discount codes' views are.
// Each row says its place, what it covers and the day it is due, and opens its count.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge, type BadgeTone } from "@maneman/ui/Badge";
import { RowButton } from "@maneman/ui/Button";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ViewRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { RowHead } from "@maneman/ui/RowHead";
import { ACTIONS, RowActions, Table } from "@maneman/ui/Table";
import { Narrowing, SortHeads, TableEnd } from "@maneman/ui/TableTools";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import type { RowOpener } from "@maneman/ui/useRowPanel";
import { useTableView, type Column, type TableView } from "@maneman/ui/useTableView";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDate } from "@maneman/web-kit/plain-date";
import type { RefObject } from "react";
import { counts as copy } from "../content/counts.ts";
import { useIsPhone } from "../lib/media.ts";
import type { CountTasks } from "./CountClasses.tsx";
import { whatOf } from "./CountTask.tsx";
import styles from "./counts.module.css";

type CountTask = CountTasks["tasks"][number];

export type Chip = keyof typeof copy.chips;

const CHIPS: readonly Chip[] = ["due", "sign_off", "done"];

/** To count, or count again, is the counter's work; a sign-off is a manager's. */
const CHIP_OF: Readonly<Record<CountTask["state"], Chip>> = {
  open: "due",
  recount: "due",
  sign_off: "sign_off",
  done: "done",
};

const STATE_TONES: Readonly<Record<CountTask["state"], BadgeTone>> = {
  open: "attention",
  recount: "warning",
  sign_off: "attention",
  done: "done",
};

const again = (task: CountTask): number => (task.state === "recount" ? 0 : 1);

/** Those to count again first, then the longest due. */
const firstToAct = (a: CountTask, b: CountTask): number => again(a) - again(b) || a.due_on.localeCompare(b.due_on);
const latestFirst = (a: CountTask, b: CountTask): number => b.due_on.localeCompare(a.due_on);

const isOverdue = (task: CountTask): boolean => task.state !== "done" && task.due_on < todayInIndia(apiNow());
const dueWords = (task: CountTask): string =>
  isOverdue(task) ? copy.overdue(plainDate(task.due_on)) : plainDate(task.due_on);
const openWords = (task: CountTask): string => `${copy.act[task.state]} · ${copy.heading(task.place, whatOf(task))}`;

const [placeHead, whatHead, dueHead, statusHead] = copy.columns;

const COLUMNS: readonly Column<CountTask>[] = [
  { label: placeHead, sort: (task) => task.place, choice: (task) => task.place, className: styles.place },
  { label: whatHead, sort: whatOf, className: styles.what },
  { label: dueHead, sort: (task) => task.due_on, className: styles.due },
  { label: statusHead, sort: (task) => copy.states[task.state], className: styles.status },
];

function State({ task }: { task: CountTask }) {
  return <Badge tone={STATE_TONES[task.state]}>{copy.states[task.state]}</Badge>;
}

function CountTable({ view, opener }: { view: TableView<CountTask>; opener: RowOpener }) {
  return (
    <Table fixed>
      <thead>
        <tr>
          <SortHeads view={view} />
          <th scope="col" className={styles.next}>
            <VisuallyHidden>{copy.next}</VisuallyHidden>
          </th>
        </tr>
      </thead>
      <tbody>
        {view.shown.map((task) => (
          <tr key={task.id}>
            <RowHead>{task.place}</RowHead>
            <td>{keptWhole(whatOf(task))}</td>
            <td>{isOverdue(task) ? <Badge tone="warning">{dueWords(task)}</Badge> : dueWords(task)}</td>
            <td>
              <State task={task} />
            </td>
            <td className={ACTIONS}>
              <RowActions>
                <RowButton icon={ACTION_ICONS.clipboardCheck} aria-label={openWords(task)} {...opener(task.id)}>
                  {copy.act[task.state]}
                </RowButton>
              </RowActions>
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

function Listed({ chip, tasks, opener }: { chip: Chip; tasks: readonly CountTask[]; opener: RowOpener }) {
  const view = useTableView(tasks, COLUMNS, { search: (task) => `${task.place} ${whatOf(task)}` });
  const phone = useIsPhone();
  if (tasks.length === 0) return <EmptyState look="panel" line={copy.noneIn[chip]} />;
  return (
    <>
      <Narrowing view={view} label={copy.find} />
      {phone ? (
        <ViewRows
          rows={view.shown}
          label={copy.chips[chip]}
          row={(task) => ({
            key: task.id,
            title: task.place,
            meta: dotted(whatOf(task), dueWords(task)),
            end: <State task={task} />,
            label: openWords(task),
            onClick: opener(task.id).onClick,
          })}
        />
      ) : (
        <CountTable view={view} opener={opener} />
      )}
      <TableEnd view={view} />
    </>
  );
}

export function CountList(props: {
  readonly tasks: readonly CountTask[];
  readonly chip: Chip;
  readonly onChip: (chip: Chip) => void;
  readonly opener: RowOpener;
  /** The chips, which the keyboard goes back to where the row it left is under another. */
  readonly chips: RefObject<HTMLDivElement | null>;
}) {
  const { tasks, chip } = props;
  const under = (each: Chip) => tasks.filter((task) => CHIP_OF[task.state] === each);
  return (
    <Panel titleId="count-tasks" title={copy.title}>
      {tasks.length === 0 ? (
        <EmptyState look="panel" line={copy.none} />
      ) : (
        <>
          <div ref={props.chips} className={styles.views} role="radiogroup" aria-label={statusHead}>
            {CHIPS.map((each) => (
              <ToggleButton
                key={each}
                asRadio
                filled
                pressed={chip === each}
                count={under(each).length}
                onClick={() => {
                  props.onChip(each);
                }}
              >
                {copy.chips[each]}
              </ToggleButton>
            ))}
          </div>
          <Listed
            key={chip}
            chip={chip}
            tasks={under(chip).sort(chip === "done" ? latestFirst : firstToAct)}
            opener={props.opener}
          />
        </>
      )}
    </Panel>
  );
}
