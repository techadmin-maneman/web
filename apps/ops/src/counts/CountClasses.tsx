// Each item's count class (docs/decisions/0185-cycle-counts.md): its kind's own, a hair system weekly and the rest
// quarterly, or the one ops set. Read beside the counts as the redesign draws them; changed in a drawer, for those
// who may.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { useSaid } from "../lib/said.ts";
import styles from "./counts.module.css";
import { Toast } from "@maneman/ui/Toast";
import type { Success } from "@maneman/web-kit/api";
import { Panel } from "@maneman/ui/Panel";
import { Select } from "@maneman/ui/Field";
import { SettingRow } from "@maneman/ui/SettingRow";
import { DescriptionList } from "@maneman/ui/DescriptionList";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import type { paths } from "../api-schema.ts";
import { counts as copy } from "../content/counts.ts";
import { useRereadOnChange } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { countsApi } from "./counts-api.ts";

export type CountTasks = Success<paths["/api/count-tasks"]["get"]>;
type CountClass = CountTasks["classes"][number]["count_class"];

const CLASSES: readonly CountClass[] = ["weekly", "monthly", "quarterly"];
const OWN = "";

/** The class an item's kind takes until ops set one: a hair system weekly, the rest quarterly. */
const kindsOwn = (item: CountTasks["classes"][number]): CountClass => (item.hair_system ? "weekly" : "quarterly");

/** An item's class in words: the one ops set, else its kind's. */
const classOf = (item: CountTasks["classes"][number]): string =>
  copy.classes[item.set ? item.count_class : kindsOwn(item)];

/** Each item's class, a row each; Change, for those who may, opens them to be set. */
export function CountClasses(props: {
  countTasks: CountTasks;
  mayChange: boolean;
  onChanged: (countTasks: CountTasks) => void;
}) {
  const { countTasks } = props;
  return (
    <Panel
      titleId="count-classes"
      title={copy.classesTitle}
      actions={
        props.mayChange && (
          <DrawerButton icon={ACTION_ICONS.pencil} label={copy.change} title={copy.classesTitle}>
            {() => <ClassChoices countTasks={countTasks} onChanged={props.onChanged} />}
          </DrawerButton>
        )
      }
    >
      <DescriptionList
        layout="ends"
        className={styles.classes}
        items={countTasks.classes.map((item) => ({ term: keptWhole(item.name), details: classOf(item) }))}
      />
    </Panel>
  );
}

function ClassChoices({
  countTasks,
  onChanged,
}: {
  countTasks: CountTasks;
  onChanged: (countTasks: CountTasks) => void;
}) {
  const [said, say] = useSaid();
  const [refused, setRefused] = useState<{ readonly code: string; readonly said: string } | null>(null);
  useRereadOnChange(refused?.said ?? null);
  const [busy, once] = useOneAtATime();
  /** The one being set, shown as chosen until it is answered. */
  const [sent, setSent] = useState<{ readonly code: string; readonly chosen: string } | null>(null);
  const change = (code: string, chosen: string) =>
    once(async () => {
      setRefused(null);
      setSent({ code, chosen });
      const answer = await countsApi.setCountClass(code, {
        count_class: chosen === OWN ? null : (chosen as CountClass),
      });
      if (answer.ok) {
        onChanged(answer.body);
        say(copy.classSaid);
      } else setRefused({ code, said: errorText(copy.errors, { code: answer.code, fields: answer.fields }) });
      setSent(null);
    });
  return (
    <>
      {countTasks.classes.map((item) => {
        const own = kindsOwn(item);
        const chosen = sent?.code === item.consumable_code ? sent.chosen : null;
        return (
          <SettingRow
            key={item.consumable_code}
            label={keptWhole(item.name)}
            error={refused?.code === item.consumable_code ? refused.said : null}
            announce
          >
            {(control) => (
              <Select
                {...control}
                width="choice"
                value={chosen ?? (item.set ? item.count_class : OWN)}
                disabled={busy}
                onChange={(event) => void change(item.consumable_code, event.target.value)}
              >
                <option value={OWN}>{copy.ownClass(copy.classes[own])}</option>
                {CLASSES.map((each) => (
                  <option key={each} value={each}>
                    {copy.classes[each]}
                  </option>
                ))}
              </Select>
            )}
          </SettingRow>
        );
      })}
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
    </>
  );
}
