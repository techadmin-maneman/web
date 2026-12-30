// Settings › Window times: the day's eight half-slot starts and its end, from which the morning, afternoon and evening
// are read (docs/decisions/0102-window-times.md). A change applies from a day nothing is booked or bookable on, which
// the API names as the earliest; the last, while still to come, is withdrawn from its line, with Undo. A change is made
// beside the page, each window's hours read beneath its boxes as they are typed, before it is set.

import { EmptyState } from "@maneman/ui/EmptyState";
import { Fact } from "@maneman/ui/DescriptionList";
import { SettingPairs } from "@maneman/ui/ValueRow";
import { Toast } from "@maneman/ui/Toast";
import { PageActions } from "../frame/PageHead.tsx";
import { DatePicker } from "@maneman/ui/DatePicker";
import { Field } from "@maneman/ui/Field";
import { TimePicker } from "@maneman/ui/TimePicker";
import { indiaDate } from "@maneman/web-kit/dates";
import { Button } from "@maneman/ui/Button";
import { Panel } from "@maneman/ui/Panel";
import { useLoad } from "@maneman/ui/useLoad";
import { usePressed } from "@maneman/ui/usePressed";
import { hoursFromTo } from "../lib/written.ts";
import { windowTimesOf } from "@rules/policy/slot-times.ts";
import { WINDOW_SLOT_MAP } from "@rules/config/scheduling.ts";
import { useState } from "react";
import type { SlotTimes } from "../api.ts";
import { AddForm } from "@maneman/ui/AddForm";
import { DrawerButton } from "@maneman/ui/DrawerButton";
import form from "@maneman/ui/forms.module.css";
import { settings } from "../content/settings.ts";
import { useAccess } from "../lib/access.ts";
import { whoWords } from "../lib/who.ts";
import { useSaid } from "../lib/said.ts";
import { useTakeOff } from "../lib/take-off.tsx";
import { PanelWaits, WaitingAction } from "../lib/PanelWaits.tsx";
import { plainDay } from "@maneman/web-kit/plain-date";
import { settingsApi } from "./settings-api.ts";
import styles from "./window-times.module.css";

const copy = settings.windowTimes;
const WINDOWS = ["morning", "afternoon", "evening"] as const;

/** A day's times as they are typed: the eight starts and the end. */
interface Draft {
  readonly from: string;
  readonly starts: readonly string[];
  readonly end: string;
}

const hoursOf = (times: { unitStarts: readonly string[]; dayEnd: string }) => {
  const windows = windowTimesOf(times);
  return (window: (typeof WINDOWS)[number]) => hoursFromTo(windows[window].start, windows[window].end);
};

/** A half-slot's box name: the window it belongs to, and which of that window's half-slots it is. */
function startLabel(unit: number): string {
  const window = WINDOWS.find((each) => WINDOW_SLOT_MAP[each].includes(unit)) ?? WINDOWS[0];
  return copy.start(copy.window[window], WINDOW_SLOT_MAP[window].indexOf(unit) + 1);
}

/** The times in force, a window a row, under "In force since" their first day, as the redesign titles them. */
function InForce({ times }: { times: SlotTimes }) {
  const hours = hoursOf({ unitStarts: times.in_force.unit_starts, dayEnd: times.in_force.day_end });
  const since = times.in_force.applies_from === null ? null : plainDay(times.in_force.applies_from);
  return (
    <Panel titleId="window-times" title={copy.inForceSince(since)}>
      <SettingPairs>
        {WINDOWS.map((window) => (
          <Fact key={window} term={copy.window[window]} details={hours(window)} />
        ))}
      </SettingPairs>
    </Panel>
  );
}

/** The day's eight starts and its end, each a box. */
function TimeBoxes({ draft, onDraft }: { draft: Draft; onDraft: (draft: Draft) => void }) {
  return (
    <div className={form.fields}>
      {draft.starts.map((start, index) => (
        <Field key={index} label={startLabel(index)} className={form.field}>
          {(control) => (
            <TimePicker
              {...control}
              label={startLabel(index)}
              value={start}
              onTime={(time) => {
                onDraft({ ...draft, starts: draft.starts.map((each, at) => (at === index ? time : each)) });
              }}
            />
          )}
        </Field>
      ))}
      <Field label={copy.dayEnd} className={form.field} box="day_end">
        {(control) => (
          <TimePicker
            {...control}
            label={copy.dayEnd}
            value={draft.end}
            onTime={(end) => {
              onDraft({ ...draft, end });
            }}
          />
        )}
      </Field>
    </div>
  );
}

/** A change of the times, from a day the API allows, each window's hours read beside what they are now. */
function ChangeForm(props: { times: SlotTimes; onSet: () => void; onCancel: () => void }) {
  const { times } = props;
  const [draft, setDraft] = useState<Draft>({
    from: times.earliest,
    starts: times.in_force.unit_starts,
    end: times.in_force.day_end,
  });
  const was = hoursOf({ unitStarts: times.in_force.unit_starts, dayEnd: times.in_force.day_end });
  const now = hoursOf({ unitStarts: draft.starts, dayEnd: draft.end });
  const whole = draft.from !== "" && draft.starts.every((start) => start !== "") && draft.end !== "";
  return (
    <AddForm
      asks="changing"
      title={copy.formTitle}
      words={copy}
      errors={copy.errors}
      boxes={["applies_from", "day_end"]}
      send={() =>
        settingsApi.setSlotTimes({ applies_from: draft.from, unit_starts: [...draft.starts], day_end: draft.end })
      }
      onAdded={props.onSet}
      onCancel={props.onCancel}
    >
      <Field label={copy.appliesFrom} className={form.field} box="applies_from">
        {(control) => (
          <DatePicker
            {...control}
            label={copy.appliesFrom}
            min={times.earliest}
            value={draft.from}
            onDay={(day) => {
              setDraft({ ...draft, from: day });
            }}
          />
        )}
      </Field>
      <TimeBoxes draft={draft} onDraft={setDraft} />
      {whole && (
        <ul className={styles.summary} aria-label={copy.summary}>
          {WINDOWS.map((window) => (
            <li key={window}>{copy.change(copy.window[window], was(window), now(window))}</li>
          ))}
          <li>{copy.from(plainDay(draft.from))}</li>
        </ul>
      )}
    </AddForm>
  );
}

/** Each window's hours as a change sets them. */
function setsOf(change: SlotTimes["changes"][number]): string[] {
  const hours = hoursOf({ unitStarts: change.unit_starts, dayEnd: change.day_end });
  return WINDOWS.map((window) => `${copy.window[window]} ${hours(window)}`);
}

/**
 * Every change set, each from its day, by whom, and what it sets; the last, while still to come, may be withdrawn: the
 * API refuses once a visit is booked or held on its day or after.
 */
function Changes({ times, shows }: { times: SlotTimes; shows: (times: SlotTimes) => void }) {
  const mayWithdraw = useAccess().mayCall("POST /api/slot-times/withdraw");
  const { busy, take, refusal } = useTakeOff(copy.errors);
  const pressed = usePressed(busy);
  const withdraw = (from: string) => {
    take({
      ...{ name: plainDay(from), says: copy.withdrawn },
      send: () => settingsApi.withdrawSlotTimes(from),
      took: ({ undo }) => undo,
      putBack: settingsApi.setSlotTimes,
      read: settingsApi.slotTimes,
      isOn: ({ changes }) => changes.some((change) => change.applies_from === from),
      shows,
    });
  };
  if (times.changes.length === 0) return <EmptyState look="panel" line={copy.none} />;
  const last = times.changes.at(-1);
  const toCome = last !== undefined && last.applies_from !== times.in_force.applies_from;
  return (
    <>
      {refusal}
      <ul className={form.rules} data-table="">
        {times.changes.map((change) => (
          <li key={`${change.applies_from}-${change.set_at}`} className={form.rule}>
            {copy.setBy(plainDay(change.applies_from), whoWords(change.set_by), plainDay(indiaDate(change.set_at)))}
            <br />
            {copy.sets(setsOf(change))}
            {mayWithdraw && toCome && change === last && (
              <div className={form.actions}>
                <Button
                  variant="secondary"
                  tone="danger"
                  size="small"
                  words
                  aria-label={copy.withdrawing.label(plainDay(change.applies_from))}
                  {...pressed(change.applies_from, () => {
                    withdraw(change.applies_from);
                  })}
                >
                  {copy.withdrawing.open}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function WindowTimes() {
  const access = useAccess();
  const [loaded, retry, setTimes] = useLoad(settingsApi.slotTimes);
  const [said, say] = useSaid();
  const mayChange = access.mayCall("POST /api/slot-times");
  if (loaded.state !== "loaded") {
    return (
      <Panel titleId="window-times" title={copy.inForceSince(null)}>
        <WaitingAction loaded={loaded} label={copy.formTitle} may={mayChange} />
        <PanelWaits loaded={loaded} onRetry={retry} />
      </Panel>
    );
  }
  const times = loaded.value;
  return (
    <>
      <PageActions>
        {mayChange && (
          <DrawerButton variant="primary" label={copy.formTitle}>
            {(close) => (
              <ChangeForm
                key={times.earliest}
                times={times}
                onSet={() => {
                  say(copy.set);
                  close();
                  retry();
                }}
                onCancel={close}
              />
            )}
          </DrawerButton>
        )}
      </PageActions>
      <InForce times={times} />
      {said !== null && <Toast key={said.nth}>{said.words}</Toast>}
      <Panel titleId="window-times-changes" title={copy.history}>
        <Changes times={times} shows={setTimes} />
      </Panel>
    </>
  );
}
