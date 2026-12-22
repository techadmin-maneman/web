// A count of one item at one place, started now rather than waiting for the morning's tasks
// (docs/decisions/0185-cycle-counts.md), in the drawer the page's action opens.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { Field, Select } from "@maneman/ui/Field";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import form from "@maneman/ui/forms.module.css";
import { counts as copy } from "../content/counts.ts";
import type { CountTask, CountTasks } from "./CountClasses.tsx";
import { FormRefusal } from "@maneman/ui/Refusal";
import { FormActions } from "@maneman/ui/FormActions";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { countsApi } from "./counts-api.ts";

export function StartCount({
  countTasks,
  onStarted,
}: {
  countTasks: CountTasks;
  onStarted: (task: CountTask) => void;
}) {
  const [place, setPlace] = useState("");
  const [item, setItem] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const start = async () => {
    setFailure(null);
    const answer = await countsApi.startCount({ place_id: place, consumable_code: item });
    if (answer.ok) {
      onStarted(answer.body.task);
    } else setFailure({ code: answer.code, fields: answer.fields });
  };
  return (
    <>
      <div className={form.group}>
        <Field label={copy.place} className={form.field} error={boxError(copy.errors, failure, "place_id")}>
          {(control) => (
            <Select
              {...control}
              value={place}
              disabled={busy}
              onChange={(event) => {
                setPlace(event.target.value);
              }}
            >
              <option value="">{copy.choose}</option>
              {countTasks.places.map((each) => (
                <option key={each.id} value={each.id}>
                  {each.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={copy.item} className={form.field} error={boxError(copy.errors, failure, "consumable_code")}>
          {(control) => (
            <Select
              {...control}
              value={item}
              disabled={busy}
              onChange={(event) => {
                setItem(event.target.value);
              }}
            >
              <option value="">{copy.choose}</option>
              {countTasks.classes.map((each) => (
                <option key={each.consumable_code} value={each.consumable_code}>
                  {each.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <FormActions>
          <Button
            icon={ACTION_ICONS.clipboardCheck}
            variant="primary"
            size="small"
            busy={busy}
            disabled={place === "" || item === ""}
            onClick={() => void once(start)}
          >
            {copy.start}
          </Button>
        </FormActions>
      </div>
      <FormRefusal
        className={form.error}
        errors={copy.errors}
        failure={failure}
        boxes={["place_id", "consumable_code"]}
      />
    </>
  );
}
