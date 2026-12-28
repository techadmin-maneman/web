// What a period's button opens (./DateRange.tsx): presets, the two days to type and a calendar, in the popover's two
// months or a sheet's one. How a period is chosen in it is ./useChoosingDays.ts's.

import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDate } from "@maneman/web-kit/plain-date";
import { useEffect, useRef, type MouseEvent, type RefObject } from "react";
import { BesidePanel } from "./BesidePanel.tsx";
import { Button } from "./Button.tsx";
import { Calendar } from "./Calendar.tsx";
import { NONE, presetsWithin, same, type DayRange, type Preset } from "./calendar-days.ts";
import { classes } from "./classes.ts";
import { DATES } from "./date-words.ts";
import { rangeWords, realDays } from "./period-words.ts";
import { Field, TextInput } from "./Field.tsx";
import { Sheet } from "./Sheet.tsx";
import { ToggleButton } from "./ToggleButton.tsx";
import { strong, typeLook } from "./type.ts";
import { useChoosingDays, type End, type RangeProps } from "./useChoosingDays.ts";
import { CLOSE } from "./words.ts";
import styles from "./date-range-panel.module.css";

/** One of the period's days to type; what cannot be taken stays as typed, with why beneath. */
function DayBox(props: {
  readonly name: string;
  /** As typed, or as it can be typed, whatever the app writes its days as. */
  readonly words: string;
  readonly why: string | null;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onType: (text: string) => void;
  readonly onTake: () => void;
}) {
  return (
    <Field label={props.name} error={props.why === null ? null : keptWhole(props.why)}>
      {(control) => (
        <TextInput
          {...control}
          ref={props.inputRef}
          autoComplete="off"
          value={props.words}
          onChange={(event) => {
            props.onType(event.target.value);
          }}
          onBlur={props.onTake}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            // Taken here, and not sent with the form the range stands in.
            event.preventDefault();
            props.onTake();
          }}
        />
      )}
    </Field>
  );
}

/** A press on the calendar or its foot leaves the box typed in where it is, so nothing moves under the press. */
const keepBox = (event: MouseEvent) => {
  event.preventDefault();
};

/** The presets that may be chosen, and Custom, which goes to the first box: a menu's rows, or in a sheet a line of pills. */
function Presets(props: {
  readonly offered: readonly (readonly [Preset, DayRange])[];
  readonly pills: boolean;
  /** The days drawn, marked at the preset they are, or at Custom. */
  readonly drawn: DayRange;
  readonly say: (text: string) => string;
  readonly onChoose: (days: DayRange) => void;
  readonly onCustom: () => void;
}) {
  const { offered, drawn, say, pills } = props;
  const chosen = offered.find(([, days]) => same(days, drawn))?.[0];
  const preset = (key: string, words: string, pressed: boolean, press: () => void) =>
    pills ? (
      <ToggleButton key={key} pressed={pressed} onClick={press}>
        {say(words)}
      </ToggleButton>
    ) : (
      <button
        key={key}
        type="button"
        aria-pressed={pressed}
        className={typeLook("body", classes(pressed && strong, styles.preset))}
        onClick={press}
      >
        {say(words)}
      </button>
    );
  return (
    <div className={pills ? styles.pills : styles.presets}>
      {offered.map(([each, days]) =>
        preset(each, DATES.presets[each], each === chosen, () => {
          props.onChoose(days);
        }),
      )}
      {preset("custom", DATES.custom, chosen === undefined && !same(drawn, NONE), props.onCustom)}
    </div>
  );
}

/** Clear, which waits for something to clear, and Done. */
function Acts(props: {
  readonly say: (text: string) => string;
  readonly nothing: boolean;
  readonly onClear: () => void;
  readonly onDone: () => void;
}) {
  return (
    <>
      <Button variant="secondary" words disabled={props.nothing} onMouseDown={keepBox} onClick={props.onClear}>
        {props.say(DATES.clear)}
      </Button>
      <Button variant="primary" words onMouseDown={keepBox} onClick={props.onDone}>
        {props.say(DATES.done)}
      </Button>
    </>
  );
}

/** What the popover and the sheet both hold, each in its own place: presets, boxes and calendar; the words; the acts. */
function useRangePanel({ months, close, ...given }: RangeProps & { months: 1 | 2; close: () => void }) {
  const range = realDays(given.range);
  const props = { ...given, range };
  const { min, max, cleared = NONE, say = (text) => text } = props;
  const limits = { min, max };
  const today = todayInIndia(apiNow());
  const choosing = useChoosingDays(props, close);
  const { start, typed, drawn } = choosing;
  const boxes = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };
  const offered = given.presets === false ? [] : presetsWithin(today, limits);
  const dayBox = (end: End, day: string) => (
    <DayBox
      name={say(DATES[end])}
      words={typed[end] ?? (day === "" ? "" : plainDate(day))}
      why={choosing.why[end]}
      inputRef={boxes[end]}
      onType={(text) => {
        choosing.type(end, text);
      }}
      onTake={() => {
        choosing.take(end);
      }}
    />
  );
  // One day waiting for its second is a period of that day, as Done would take it.
  const words = rangeWords(drawn.to === "" && start !== null ? { from: start, to: start } : drawn);
  return {
    words: words === null ? null : say(words),
    body: (
      <div role="group" aria-label={props.label} className={months === 2 ? styles.wide : styles.choosing}>
        {offered.length > 0 && (
          <Presets
            offered={offered}
            pills={months === 1}
            drawn={drawn}
            say={say}
            onChoose={choosing.takeAndClose}
            onCustom={() => boxes.from.current?.focus()}
          />
        )}
        <div className={styles.days}>
          <div className={styles.boxes}>
            {dayBox("from", start ?? range.from)}
            {dayBox("to", start === null ? range.to : "")}
          </div>
          {/* eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- only where a press leaves the keyboard */}
          <div onMouseDown={keepBox}>
            <Calendar
              range={drawn}
              looking={choosing.looking}
              today={today}
              months={months}
              limits={limits}
              say={say}
              onPick={choosing.pick}
              onOver={choosing.setOver}
            />
          </div>
        </div>
      </div>
    ),
    acts: (
      <Acts
        say={say}
        nothing={start === null && same(range, cleared)}
        onClear={() => {
          choosing.takeAndClose(cleared);
        }}
        onDone={() => {
          const wrong = choosing.finish();
          if (wrong !== null) boxes[wrong].current?.focus();
        }}
      />
    ),
  };
}

/** A press outside the panel leaves the box typed in first, so what was typed is taken before the panel goes. */
function useTypedKept(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const away = (event: PointerEvent) => {
      const { activeElement: box } = document;
      if (!(event.target instanceof Node) || panel.current?.contains(event.target) === true) return;
      if (box instanceof HTMLInputElement && panel.current?.contains(box) === true) box.blur();
    };
    document.addEventListener("pointerdown", away, { capture: true });
    return () => {
      document.removeEventListener("pointerdown", away, { capture: true });
    };
  }, [panel]);
}

/** Two months side by side, over everything beside the button that opened them. */
export function RangePopover({
  beside,
  ...props
}: RangeProps & { beside: RefObject<HTMLElement | null>; close: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useTypedKept(panel);
  const { words, body, acts } = useRangePanel({ ...props, months: 2 });
  if (import.meta.env.MM_SHEETS === true) return null;
  return (
    <BesidePanel at={beside} label={props.label} inside={panel}>
      {body}
      <div className={styles.foot}>
        <span className={classes(strong, styles.words)}>{words}</span>
        {acts}
      </div>
    </BesidePanel>
  );
}

/** One month at a time, in a sheet. */
export function RangeSheet({ onClose, ...props }: RangeProps & { onClose: () => void }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const { body, acts } = useRangePanel({ ...props, months: 1, close: () => sheet.current?.close() });
  return (
    <Sheet ref={sheet} title={props.label} closeLabel={props.say?.(CLOSE) ?? CLOSE} foot={acts} onClose={onClose}>
      {body}
    </Sheet>
  );
}
