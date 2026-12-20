// What a period's button opens (./DateRange.tsx): presets, the two days to type and a calendar, in the popover's two
// months or a sheet's one. How a period is chosen in it is ./useChoosingDays.ts's.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDate } from "@maneman/web-kit/plain-date";
import { typedDay } from "@maneman/web-kit/typed";
import { useId, useEffect, useRef, type MouseEvent, type RefObject } from "react";
import { Button } from "./Button.tsx";
import { Calendar } from "./Calendar.tsx";
import { presetsWithin, type DayRange, type Preset } from "./calendar-days.ts";
import { classes } from "./classes.ts";
import { DATES } from "./date-words.ts";
import { Field, TextInput } from "./Field.tsx";
import { IconButton } from "./IconButton.tsx";
import { Sheet, SheetPanel } from "./Sheet.tsx";
import { TextButton } from "./TextLink.tsx";
import { ToggleButton } from "./ToggleButton.tsx";
import { useBeside } from "./useBeside.ts";
import { NONE, same, useChoosingDays, type End, type RangeProps } from "./useChoosingDays.ts";
import { CLOSE } from "./words.ts";
import styles from "./date-range-panel.module.css";

/** A day the calendar can draw: one that no month has, as an address may say, is not chosen. */
const realDay = (day: string): string => (typedDay(day, 0) === day ? day : "");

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
    <Field label={props.name} error={props.why === null ? null : keptWhole(props.why)} announce>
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

/** The presets that may be chosen, and Custom, which goes to the first box. */
function Presets(props: {
  readonly offered: readonly (readonly [Preset, DayRange])[];
  /** The days drawn, marked at the preset they are, or at Custom. */
  readonly drawn: DayRange;
  readonly say: (text: string) => string;
  readonly onChoose: (days: DayRange) => void;
  readonly onCustom: () => void;
}) {
  const { offered, drawn, say } = props;
  const chosen = offered.find(([, days]) => same(days, drawn))?.[0];
  return (
    <div className={styles.presets}>
      {offered.map(([preset, days]) => (
        <ToggleButton
          key={preset}
          filled
          pressed={preset === chosen}
          onClick={() => {
            props.onChoose(days);
          }}
        >
          {say(DATES.presets[preset])}
        </ToggleButton>
      ))}
      <ToggleButton filled pressed={chosen === undefined && !same(drawn, NONE)} onClick={props.onCustom}>
        {say(DATES.custom)}
      </ToggleButton>
    </div>
  );
}

/** What the popover and the sheet both hold: the presets, the two boxes, the calendar, Clear and Done. */
function RangePanel({ months, close, ...given }: RangeProps & { months: 1 | 2; close: () => void }) {
  const range = { from: realDay(given.range.from), to: realDay(given.range.to) };
  const props = { ...given, range };
  const { min, max, cleared = NONE, say = (text) => text } = props;
  const limits = { min, max };
  const today = todayInIndia(apiNow());
  const choosing = useChoosingDays(props, close);
  const { start, typed } = choosing;
  const boxes = { from: useRef<HTMLInputElement>(null), to: useRef<HTMLInputElement>(null) };
  const offered = presetsWithin(today, limits);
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
  return (
    <div role="group" aria-label={props.label} className={classes(styles.choosing, months === 2 && styles.wide)}>
      {offered.length > 0 && (
        <Presets
          offered={offered}
          drawn={choosing.drawn}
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
        <div className={styles.days} onMouseDown={keepBox}>
          <Calendar
            range={choosing.drawn}
            looking={choosing.looking}
            today={today}
            months={months}
            limits={limits}
            say={say}
            onPick={choosing.pick}
            onOver={choosing.setOver}
          />
          <div className={styles.foot}>
            <TextButton
              tone="muted"
              disabled={start === null && same(range, cleared)}
              onClick={() => {
                choosing.takeAndClose(cleared);
              }}
            >
              {say(DATES.clear)}
            </TextButton>
            <Button
              variant="primary"
              size="small"
              icon={ACTION_ICONS.check}
              onClick={() => {
                const wrong = choosing.finish();
                if (wrong !== null) boxes[wrong].current?.focus();
              }}
            >
              {say(DATES.done)}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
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

/** The panel in a popover, two months side by side, over everything beside the button that opened it. */
export function RangePopover({
  beside,
  ...props
}: RangeProps & { beside: RefObject<HTMLElement | null>; close: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useBeside(true, beside, panel);
  useTypedKept(panel);
  return (
    <div ref={panel} popover="manual" className={styles.popover}>
      <RangePanel {...props} months={2} />
    </div>
  );
}

/** The panel in a sheet, one month at a time. */
export function RangeSheet({ onClose, ...props }: RangeProps & { onClose: () => void }) {
  const title = useId();
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  return (
    <Sheet ref={sheet} labelledBy={title} onClose={onClose}>
      <SheetPanel className={styles.sheet}>
        <div className={styles.head}>
          <h2 id={title} className={styles.title}>
            {props.label}
          </h2>
          <IconButton d={ICONS.cross} size="md" label={props.say?.(CLOSE) ?? CLOSE} onClick={close} />
        </div>
        <RangePanel {...props} months={1} close={close} />
      </SheetPanel>
    </Sheet>
  );
}
