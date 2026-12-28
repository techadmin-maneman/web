// Each item's count class (docs/decisions/0185-cycle-counts.md): its kind's own, a hair system weekly and the rest
// quarterly, or the one ops set. A row each, under how often it is counted; its pencil, for those who may, opens the
// item in a drawer.

import { EditableRow } from "@maneman/ui/EditableRow";
import { Field, Select } from "@maneman/ui/Field";
import { Panel } from "@maneman/ui/Panel";
import { RowGroupTitle } from "@maneman/ui/RowGroupTitle";
import { rowId } from "@maneman/ui/target";
import type { Success } from "@maneman/web-kit/api";
import { dotsKept, keptWhole } from "@maneman/web-kit/kept-whole";
import { errorText } from "@maneman/web-kit/refusal";
import { flushSync } from "react-dom";
import type { paths } from "../api-schema.ts";
import { EDITING } from "../content/common.ts";
import { counts as copy } from "../content/counts.ts";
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

const WORDS = { ...EDITING, saved: copy.classSaid };

/** One item and its class, changed in a step: kept, its row moves under its new class, and the keyboard with it. */
function ClassRow(props: {
  readonly item: Item;
  readonly mayChange: boolean;
  readonly onChanged: (countTasks: CountTasks) => void;
}) {
  const { item } = props;
  const id = idOf(item.consumable_code);
  return (
    <EditableRow<string>
      id={id}
      label={keptWhole(dotsKept(item.name))}
      words={WORDS}
      mayChange={props.mayChange}
      value={wordsOf(item)}
      start={() => (item.set ? item.count_class : OWN)}
      save={async (chosen) => {
        const answer = await countsApi.setCountClass(item.consumable_code, {
          count_class: CLASSES.find((each) => each === chosen) ?? null,
        });
        if (!answer.ok) return errorText(copy.errors, answer);
        flushSync(() => {
          props.onChanged(answer.body);
        });
        document.getElementById(id)?.querySelector("button")?.focus();
        return null;
      }}
      undo={false}
    >
      {(control, chosen, choose) => (
        <Field label={copy.countClass} id={control.id}>
          {(own) => (
            <Select
              {...own}
              aria-describedby={control["aria-describedby"]}
              aria-invalid={control["aria-invalid"]}
              width="area"
              value={chosen}
              onChange={(event) => {
                choose(event.target.value);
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
      )}
    </EditableRow>
  );
}

export function CountClasses(props: {
  readonly countTasks: CountTasks;
  readonly mayChange: boolean;
  readonly onChanged: (countTasks: CountTasks) => void;
}) {
  const items = props.countTasks.classes;
  return (
    <Panel titleId="count-classes" title={copy.classesTitle}>
      {CLASSES.map((each) => {
        const those = items.filter((item) => classOf(item) === each);
        if (those.length === 0) return null;
        const id = `counted-${each}`;
        return (
          <div key={each} role="group" aria-labelledby={id}>
            <RowGroupTitle id={id}>{copy.classGroup(copy.classes[each], those.length)}</RowGroupTitle>
            {those.map((item) => (
              <ClassRow
                key={item.consumable_code}
                item={item}
                mayChange={props.mayChange}
                onChanged={props.onChanged}
              />
            ))}
          </div>
        );
      })}
    </Panel>
  );
}
