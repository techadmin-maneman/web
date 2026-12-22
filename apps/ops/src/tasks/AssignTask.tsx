// A task given to another member of staff who has signed in to the console, or handed back, in a drawer over the
// task's own (docs/decisions/0092-task-owners.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Field, Select } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import form from "@maneman/ui/forms.module.css";
import { Refused } from "@maneman/ui/Refusal";
import { SubmitButton } from "@maneman/ui/SubmitButton";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Failure } from "@maneman/web-kit/refusal";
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
  /** It is theirs, or nobody's with null. */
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
      const answer = await tasksApi.setTaskOwner(group, task.id, chosen === "" ? null : chosen);
      if (answer.ok) onOwner(answer.body.owner);
      else setFailed(answer);
    });
  return (
    <FormDrawer title={copy.title} sub={formSubOf(task, subject)} busy={busy} onClose={onClose}>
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
        <FormActions>
          <SubmitButton icon={ACTION_ICONS.userCheck} busy={busy}>
            {busy ? copy.saving : copy.save}
          </SubmitButton>
          <CancelButton disabled={busy} onClick={onClose} />
        </FormActions>
        <Refused failed={failed} errors={copy.errors} />
      </form>
    </FormDrawer>
  );
}
