// A task given to another member of staff who has signed in to the console, or handed back, in a step of the
// task's drawer (docs/decisions/0092-task-owners.md).

import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select } from "@maneman/ui/Field";
import { ActionBar } from "@maneman/ui/ActionBar";
import { DrawerStep } from "@maneman/ui/DrawerStep";
import form from "@maneman/ui/forms.module.css";
import { Refused } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { sayKept } from "@maneman/ui/one-undo";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { Task, TaskGroup } from "../api.ts";
import { tasks } from "../content.ts";
import { staffName } from "../lib/who.ts";
import { formSubOf } from "./task-subs.ts";
import { tasksApi } from "./tasks-api.ts";

const copy = tasks.owner;

export function AssignTask({
  group,
  task,
  subject,
  owner,
  me,
  staff,
  onOwner,
  onClose,
}: {
  readonly group: TaskGroup["group"];
  readonly task: Task;
  readonly subject: string;
  readonly owner: string | null;
  readonly me: string | null;
  readonly staff: readonly string[];
  /** It is theirs, or nobody's with null; `onClose` follows. */
  readonly onOwner: (owner: string | null) => void;
  readonly onClose: () => void;
}) {
  const others = staff.filter((email) => email !== owner);
  const [chosen, setChosen] = useState(others[0] ?? "");
  const [failed, setFailed] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const assign = () =>
    once(async () => {
      setFailed(null);
      const kept = sayKept(subject);
      const answer = await tasksApi.setTaskOwner(group, task.id, chosen === "" ? null : chosen, owner);
      if (!answer.ok) {
        setFailed(answer);
        return;
      }
      const { owner: given } = answer.body;
      onOwner(given);
      onClose();
      if (given === owner) return;
      kept(async () => {
        const back = await tasksApi.setTaskOwner(group, task.id, owner, given);
        return back.ok ? null : errorText(copy.errors, back);
      });
    });
  return (
    <DrawerStep title={copy.title} sub={formSubOf(task, subject)} busy={busy} onBack={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void assign();
        }}
      >
        <div className={form.fields}>
          <Field label={copy.giveTo} className={form.wide}>
            {(control) => (
              <Select
                {...control}
                value={chosen}
                disabled={busy}
                onChange={(event) => {
                  setChosen(event.currentTarget.value);
                }}
              >
                {others.map((email) => (
                  <option key={email} value={email}>
                    {email === me ? copy.you(staffName(email)) : staffName(email)}
                  </option>
                ))}
                {owner !== null && <option value="">{copy.giveNobody}</option>}
              </Select>
            )}
          </Field>
        </div>
        <Refused failed={failed} errors={copy.errors} />
        <ActionBar cancel={<CancelButton disabled={busy} onClick={onClose} />}>
          <Button type="submit" variant="primary" busy={busy} busyLabel={copy.saving}>
            {copy.save}
          </Button>
        </ActionBar>
      </form>
    </DrawerStep>
  );
}
