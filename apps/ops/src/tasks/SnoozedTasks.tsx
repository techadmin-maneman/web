// The tasks snoozed, on a tab of their own (docs/decisions/0411-snoozed-tasks-in-view.md): when each comes back by
// itself, who snoozed it, and Unsnooze, which puts it back on the list now. At a desk a table; on a phone a list whose
// row opens the same in a drawer.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { Drawer } from "@maneman/ui/Drawer";
import { EmptyState } from "@maneman/ui/EmptyState";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Panel } from "@maneman/ui/Panel";
import { Refusal } from "@maneman/ui/Refusal";
import { RowHead } from "@maneman/ui/RowHead";
import { ACTIONS, RowActions, Table } from "@maneman/ui/Table";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { WholeWords } from "@maneman/ui/WholeWords";
import { apiNow } from "@maneman/web-kit/clock";
import { addDays, clockOf, indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { dotted, keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Tasks } from "../api.ts";
import { CLOSE, tasks } from "../content.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { taskNeed, useAccess } from "../lib/access.ts";
import { useIsPhone } from "../lib/media.ts";
import { subjectOf, taskClientPath } from "../lib/task-links.ts";
import { ownerName } from "./TaskDetail.tsx";
import { subOf } from "./task-subs.ts";
import { tasksApi } from "./tasks-api.ts";
import styles from "./tasks-screen.module.css";

const copy = tasks.snooze;

export type SnoozedTask = Tasks["snoozed"][number];

const keyOf = ({ group, task }: SnoozedTask): string => `${group}/${task.id}`;

/** "Tomorrow, 10:00 am", "Today, 10:00 am" or "Tue 24 Nov, 10:00 am": when a snoozed task comes back, its day and time each whole. */
function backWords(until: string): string {
  const day = indiaDate(until);
  const today = todayInIndia(apiNow());
  const named = new Map([
    [today, copy.today],
    [addDays(today, 1), copy.tomorrow],
  ]);
  return `${keptWhole(named.get(day) ?? plainDay(day))}, ${keptWhole(clockOf(until))}`;
}

/** Whom it is about, the way to their page where there is one. */
function Subject({ snoozed: { group, task } }: { readonly snoozed: SnoozedTask }) {
  const subject = subjectOf(group, task);
  return task.person === null ? subject : <OpsLink to={taskClientPath(group, task.person.id)}>{subject}</OpsLink>;
}

interface Props {
  readonly snoozed: readonly SnoozedTask[];
  readonly me: string | null;
  readonly now: Date;
  /** It is back on the list. */
  readonly onBack: (snoozed: SnoozedTask) => void;
}

/** Putting one back now: the press, what is on its way, and the refusal's code. */
function useUnsnooze({ group, task }: SnoozedTask, onBack: () => void) {
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const unsnooze = () =>
    once(async () => {
      setFailed(null);
      const answer = await tasksApi.unsnoozeTask(group, task.id);
      if (answer.ok) onBack();
      else setFailed(answer.code);
    });
  return { unsnooze, busy, refused: failed === null ? null : errorText(copy.errors, { code: failed }) };
}

/** The button that puts it back, for a person who may act on its kind. */
function Unsnooze(props: {
  readonly snoozed: SnoozedTask;
  readonly primary?: boolean;
  readonly waking: ReturnType<typeof useUnsnooze>;
}) {
  const { group, task } = props.snoozed;
  if (!useAccess().reaches(taskNeed(group, "act"))) return null;
  return (
    <Button
      icon={ACTION_ICONS.undo2}
      variant={props.primary === true ? "primary" : "outline"}
      size="small"
      busy={props.waking.busy}
      aria-label={copy.backLabel(tasks.groups[group], subjectOf(group, task))}
      onClick={() => void props.waking.unsnooze()}
    >
      {copy.unsnooze}
    </Button>
  );
}

const byWords = (by: string, me: string | null): string => (by === me ? copy.you : ownerName(by));

/** On a phone: the same, a row opened. */
function SnoozedDrawer(props: Omit<Props, "snoozed"> & { readonly snoozed: SnoozedTask; onDismiss: () => void }) {
  const { snoozed, me, now, onDismiss } = props;
  const titleId = useId();
  const waking = useUnsnooze(snoozed, () => {
    // The drawer shuts first, so the list behind it can take the keyboard.
    onDismiss();
    requestAnimationFrame(() => {
      props.onBack(snoozed);
    });
  });
  return createPortal(
    <Drawer
      titleId={titleId}
      title={subjectOf(snoozed.group, snoozed.task)}
      sub={subOf(snoozed.task, now)}
      close={CLOSE}
      onDismiss={onDismiss}
      foot={
        <div className={styles.snoozedFoot}>
          <Unsnooze snoozed={snoozed} primary waking={waking} />
          {waking.refused !== null && <Refusal inline said={waking.refused} />}
        </div>
      }
    >
      <DescriptionList
        layout="list"
        items={[
          { term: tasks.columns.what, details: tasks.groups[snoozed.group] },
          { term: tasks.columns.who, details: <Subject snoozed={snoozed} /> },
          { term: copy.back, details: backWords(snoozed.until) },
          { term: copy.by, details: byWords(snoozed.snoozed_by, me) },
        ]}
      />
    </Drawer>,
    document.body,
  );
}

/** One task's row; a refusal on a line of its own beneath it, as wide as the table. */
function SnoozedRow(props: Pick<Props, "me" | "now"> & { readonly snoozed: SnoozedTask; readonly onBack: () => void }) {
  const { snoozed, me, now } = props;
  const waking = useUnsnooze(snoozed, props.onBack);
  const sub = subOf(snoozed.task, now);
  return (
    <>
      <tr>
        <RowHead meta={sub === "" ? undefined : sub}>{tasks.groups[snoozed.group]}</RowHead>
        <td>
          <Subject snoozed={snoozed} />
        </td>
        <td>{backWords(snoozed.until)}</td>
        <td>{byWords(snoozed.snoozed_by, me)}</td>
        <td className={ACTIONS}>
          <RowActions>
            <Unsnooze snoozed={snoozed} waking={waking} />
          </RowActions>
        </td>
      </tr>
      {waking.refused !== null && (
        <tr>
          <td colSpan={5}>
            <Refusal inline said={waking.refused} />
          </td>
        </tr>
      )}
    </>
  );
}

function SnoozedTable({ snoozed, me, now, onBack }: Props) {
  return (
    <Table fixed className={styles.snoozed}>
      <thead>
        <tr>
          <th scope="col">{tasks.columns.what}</th>
          <th scope="col">{tasks.columns.who}</th>
          <th scope="col">{copy.back}</th>
          <th scope="col">{copy.by}</th>
          <th scope="col" />
        </tr>
      </thead>
      <tbody>
        {snoozed.map((each) => (
          <SnoozedRow
            key={keyOf(each)}
            snoozed={each}
            me={me}
            now={now}
            onBack={() => {
              onBack(each);
            }}
          />
        ))}
      </tbody>
    </Table>
  );
}

export function SnoozedTasks(props: Props) {
  const { snoozed, now } = props;
  const phone = useIsPhone();
  const heading = useRef<HTMLHeadingElement>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const open = snoozed.find((each) => keyOf(each) === opened);
  const onBack = (each: SnoozedTask) => {
    props.onBack(each);
    // Its row is gone, so the keyboard goes to the list rather than to the top of the page.
    heading.current?.focus();
  };
  return (
    <Panel titleId="snoozed" title={copy.title} headingRef={heading}>
      {snoozed.length === 0 && <EmptyState look="panel" line={copy.none} />}
      {snoozed.length > 0 && !phone && <SnoozedTable {...props} onBack={onBack} />}
      {snoozed.length > 0 && phone && (
        <ListRows inPanel>
          {snoozed.map((each) => (
            <ListRow
              key={keyOf(each)}
              title={tasks.groups[each.group]}
              meta={<WholeWords text={dotted(subjectOf(each.group, each.task), subOf(each.task, now))} />}
              end={backWords(each.until)}
              endTone="muted"
              onClick={() => {
                setOpened(keyOf(each));
              }}
            />
          ))}
        </ListRows>
      )}
      {open !== undefined && (
        <SnoozedDrawer
          {...props}
          snoozed={open}
          onBack={onBack}
          onDismiss={() => {
            setOpened(null);
          }}
        />
      )}
    </Panel>
  );
}
