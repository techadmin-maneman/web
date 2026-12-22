// Each item's count class (docs/decisions/0185-cycle-counts.md): its kind's own, a hair system weekly and the rest
// quarterly, or the one ops set. A row each, under how often it is counted; its pencil, for those who may, opens the
// item in a drawer.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "@maneman/ui/Button";
import { CancelButton } from "@maneman/ui/CancelButton";
import { OpenRow } from "@maneman/ui/EditableRow";
import { Field, Fieldset, Select } from "@maneman/ui/Field";
import { FormActions } from "@maneman/ui/FormActions";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import form from "@maneman/ui/forms.module.css";
import { Panel } from "@maneman/ui/Panel";
import { Refusal } from "@maneman/ui/Refusal";
import { RowGroupTitle } from "@maneman/ui/RowGroupTitle";
import { rowId } from "@maneman/ui/target";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import type { Success } from "@maneman/web-kit/api";
import { dotsKept, keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { flushSync } from "react-dom";
import type { paths } from "../api-schema.ts";
import { EDITING } from "../content/common.ts";
import { counts as copy } from "../content/counts.ts";
import { useSaid } from "../lib/said.ts";
import { countsApi } from "./counts-api.ts";

export type CountTasks = Success<paths["/api/count-tasks"]["get"]>;
export type CountTask = CountTasks["tasks"][number];
type Item = CountTasks["classes"][number];
type CountClass = Item["count_class"];

const CLASSES: readonly CountClass[] = ["weekly", "monthly", "quarterly"];
const OWN = "";

/** The class an item's kind takes until ops set one: a hair system weekly, the rest quarterly. */
const kindsOwn = (item: Item): CountClass => (item.hair_system ? "weekly" : "quarterly");

const classOf = (item: Item): CountClass => (item.set ? item.count_class : kindsOwn(item));

/** "Weekly", or "Default (weekly)" for its kind's own. */
const wordsOf = (item: Item): string =>
  item.set ? copy.classes[item.count_class] : copy.ownClass(copy.classes[kindsOwn(item)]);

const idOf = (code: string): string => rowId("count-class", code);

function ClassForm(props: {
  readonly item: Item;
  readonly onSaved: (countTasks: CountTasks) => void;
  readonly onClose: () => void;
}) {
  const { item } = props;
  const now = item.set ? item.count_class : OWN;
  const [chosen, setChosen] = useState<CountClass | typeof OWN>(now);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, once] = useOneAtATime();
  const save = () =>
    once(async () => {
      setFailure(null);
      const answer = await countsApi.setCountClass(item.consumable_code, {
        count_class: chosen === OWN ? null : chosen,
      });
      if (answer.ok) props.onSaved(answer.body);
      else setFailure({ code: answer.code, fields: answer.fields });
    });
  return (
    <FormDrawer title={keptWhole(dotsKept(item.name))} busy={busy} onClose={props.onClose}>
      <Fieldset className={form.fields} legend={keptWhole(item.name)} legendLook="hidden" disabled={busy}>
        <Field label={copy.countClass}>
          {(control) => (
            <Select
              {...control}
              width="choice"
              value={chosen}
              onChange={(event) => {
                setChosen(CLASSES.find((each) => each === event.target.value) ?? OWN);
              }}
            >
              <option value={OWN}>{copy.ownClass(copy.classes[kindsOwn(item)])}</option>
              {CLASSES.map((each) => (
                <option key={each} value={each}>
                  {copy.classes[each]}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </Fieldset>
      <FormActions>
        <Button
          icon={ACTION_ICONS.check}
          variant="primary"
          size="small"
          busy={busy}
          disabled={chosen === now}
          onClick={() => void save()}
        >
          {EDITING.save}
        </Button>
        <CancelButton disabled={busy} onClick={props.onClose} />
      </FormActions>
      {failure !== null && <Refusal className={form.error} said={errorText(copy.errors, failure)} />}
    </FormDrawer>
  );
}

function ClassGroup(props: {
  readonly countClass: CountClass;
  readonly items: readonly Item[];
  readonly mayChange: boolean;
  readonly onOpen: (code: string) => void;
}) {
  const id = `counted-${props.countClass}`;
  return (
    <div role="group" aria-labelledby={id}>
      <RowGroupTitle id={id}>{copy.classGroup(copy.classes[props.countClass], props.items.length)}</RowGroupTitle>
      {props.items.map((item) => (
        <OpenRow
          key={item.consumable_code}
          id={idOf(item.consumable_code)}
          label={keptWhole(item.name)}
          value={wordsOf(item)}
          words={EDITING}
          mayChange={props.mayChange}
          onOpen={() => {
            props.onOpen(item.consumable_code);
          }}
        />
      ))}
    </div>
  );
}

export function CountClasses(props: {
  readonly countTasks: CountTasks;
  readonly mayChange: boolean;
  readonly onChanged: (countTasks: CountTasks) => void;
}) {
  const items = props.countTasks.classes;
  const [open, setOpen] = useState<string | null>(null);
  const [said, say] = useSaid();
  const opened = items.find((item) => item.consumable_code === open);
  const saved = (item: Item, countTasks: CountTasks) => {
    flushSync(() => {
      props.onChanged(countTasks);
      setOpen(null);
      say(copy.classSaid);
    });
    // Its row is drawn anew under its class now: the keyboard goes to its pencil there.
    document.getElementById(idOf(item.consumable_code))?.querySelector("button")?.focus();
  };
  return (
    <Panel titleId="count-classes" title={copy.classesTitle}>
      {CLASSES.map((each) => {
        const those = items.filter((item) => classOf(item) === each);
        if (those.length === 0) return null;
        return <ClassGroup key={each} countClass={each} items={those} mayChange={props.mayChange} onOpen={setOpen} />;
      })}
      {opened !== undefined && (
        <ClassForm
          item={opened}
          onSaved={(countTasks) => {
            saved(opened, countTasks);
          }}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </Panel>
  );
}
