// What a period's button opens (./DateRange.tsx): presets, the two days to type and a calendar, in the popover's two
// months or a sheet's one. The first day tapped starts the period and the second ends it; a preset is the whole of it.
// Each is taken and the panel closed; a day typed is taken as its box is left, and the other end moves along where the
// two would cross.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia, yearInIndia } from "@maneman/web-kit/dates";
import { plainDate } from "@maneman/web-kit/plain-date";
import { typedDay } from "@maneman/web-kit/typed";
import { useId, useEffect, useRef, useState, type RefObject } from "react";
import { Button } from "./Button.tsx";
import { Calendar } from "./Calendar.tsx";
import { presetsWithin, within, type DayLimits, type DayRange, type Preset } from "./calendar-days.ts";
import { classes } from "./classes.ts";
import { DATES } from "./date-words.ts";
import { Field, TextInput } from "./Field.tsx";
import { IconButton } from "./IconButton.tsx";
import { Sheet, SheetPanel } from "./Sheet.tsx";
import { ToggleButton } from "./ToggleButton.tsx";
import { useBeside } from "./useBeside.ts";
import { CLOSE } from "./words.ts";
import styles from "./date-range-panel.module.css";

const NONE: DayRange = { from: "", to: "" };

const same = (one: DayRange, other: DayRange): boolean => one.from === other.from && one.to === other.to;

export interface RangeProps extends DayLimits {
  /** What the period is, read out and over the sheet: "Payments between". */
  readonly label: string;
  /** The two days; "" is an end not chosen. */
  readonly range: DayRange;
  readonly onRange: (range: DayRange) => void;
  /** Both ends always chosen, as the days a page is read for: a box cleared keeps the day it had. */
  readonly whole?: boolean;
  /** What Clear puts back; both ends open unless the page is always read for a period. */
  readonly cleared?: DayRange;
  /** A day as the app writes it: "23 Aug". */
  readonly shown?: (day: string) => string;
  /** Each of the picker's words in the app's language. */
  readonly say?: (text: string) => string;
}

/** A day as typed; with no year, the one nearest this year that may be chosen, as 5 Jan typed in December for days ahead. */
function dayTyped(typed: string, limits: DayLimits): string | null {
  const year = yearInIndia(apiNow());
  const days = [year, year + 1, year - 1].map((each) => typedDay(typed, each));
  return days.find((day) => day !== null && within(day, limits)) ?? days[0] ?? null;
}

/** One of the period's days to type; what cannot be taken stays as typed, with why beneath. */
function DayBox(props: {
  readonly end: "from" | "to";
  readonly day: string;
  readonly limits: DayLimits;
  readonly shown: (day: string) => string;
  readonly say: (text: string) => string;
  readonly inputRef?: RefObject<HTMLInputElement | null>;
  readonly onDay: (day: string) => void;
}) {
  const { day, limits, shown, say } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const take = () => {
    if (typed === null) return;
    const read = typed.trim() === "" ? "" : dayTyped(typed, limits);
    if (read === null) {
      setWrong(say(DATES.unread));
    } else if (read !== "" && !within(read, limits)) {
      const { min, max } = limits;
      setWrong(say(min !== undefined && read < min ? DATES.earliest(shown(min)) : DATES.latest(shown(max ?? read))));
    } else {
      setWrong(null);
      setTyped(null);
      if (read !== day) props.onDay(read);
    }
  };
  return (
    <Field label={say(DATES[props.end])} error={wrong} announce>
      {(control) => (
        <TextInput
          {...control}
          ref={props.inputRef}
          autoComplete="off"
          // Written as it can be typed, whatever the app writes its days as.
          value={typed ?? (day === "" ? "" : plainDate(day))}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onBlur={take}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            // Taken here, and not sent with the form the range stands in.
            event.preventDefault();
            take();
          }}
        />
      )}
    </Field>
  );
}

/**
 * The period as it is chosen: a day tapped waits for a second, the period drawn meanwhile to the day under the pointer;
 * a day typed, a preset and the second tap are passed on at once.
 */
function useChoosing({ range, onRange, whole = false }: RangeProps, close: () => void) {
  const [start, setStart] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const take = (next: DayRange) => {
    setStart(null);
    if (!same(next, range)) onRange(next);
  };
  const takeAndClose = (next: DayRange) => {
    take(next);
    close();
  };
  return {
    start,
    setOver,
    takeAndClose,
    drawn: start === null ? range : waiting(start, over),
    pick: (day: string) => {
      if (start === null) setStart(day);
      else takeAndClose(spanOf(start, day));
    },
    type: (end: "from" | "to") => (day: string) => {
      if (day === "" && whole) return;
      // A day tapped and the other typed are the period's two ends.
      const base = start === null ? range : { from: start, to: start };
      take(end === "from" ? { from: day, to: later(day, base.to) } : { from: earlier(day, base.from), to: day });
    },
  };
}

/** The two days as a period, whichever comes first. */
const spanOf = (one: string, other: string): DayRange =>
  one < other ? { from: one, to: other } : { from: other, to: one };

/** A period whose second day is still to be tapped: to the day under the pointer, if there is one. */
const waiting = (start: string, over: string | null): DayRange =>
  over === null ? { from: start, to: "" } : spanOf(start, over);

/** The period's other end, moved along to the day typed where the two would cross; an end left open stays open. */
const later = (day: string, end: string): string => (end !== "" && day > end ? day : end);
const earlier = (day: string, end: string): string => (day !== "" && day < end ? day : end);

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
function RangePanel({ months, close, ...props }: RangeProps & { months: 1 | 2; close: () => void }) {
  const { range, min, max, cleared = NONE, shown = plainDate, say = (text) => text } = props;
  const limits = { min, max };
  const today = todayInIndia(apiNow());
  const { start, drawn, setOver, pick, type, takeAndClose } = useChoosing(props, close);
  const fromBox = useRef<HTMLInputElement>(null);
  const box = { limits, shown, say };
  return (
    <div role="group" aria-label={props.label} className={classes(styles.choosing, months === 2 && styles.wide)}>
      <Presets
        offered={presetsWithin(today, limits)}
        drawn={drawn}
        say={say}
        onChoose={takeAndClose}
        onCustom={() => fromBox.current?.focus()}
      />
      <div className={styles.days}>
        <div className={styles.boxes}>
          <DayBox {...box} end="from" day={start ?? range.from} inputRef={fromBox} onDay={type("from")} />
          <DayBox {...box} end="to" day={start === null ? range.to : ""} onDay={type("to")} />
        </div>
        <Calendar
          // Days typed are turned to, as days chosen before it opened are.
          key={`${range.from} ${range.to}`}
          range={drawn}
          today={today}
          months={months}
          limits={limits}
          say={say}
          onPick={pick}
          onOver={setOver}
        />
        <div className={styles.foot}>
          <Button
            variant="outline"
            size="small"
            icon={ACTION_ICONS.x}
            disabled={start === null && same(range, cleared)}
            onClick={() => {
              takeAndClose(cleared);
            }}
          >
            {say(DATES.clear)}
          </Button>
          <Button
            variant="primary"
            size="small"
            icon={ACTION_ICONS.check}
            onClick={() => {
              // One day tapped and no other is a period of that day.
              takeAndClose(start === null ? range : { from: start, to: start });
            }}
          >
            {say(DATES.done)}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * The panel's own ways out: a press outside it leaves the box typed in first, so what was typed is taken before the
 * panel goes, and Escape closes it alone, not the drawer it may stand over.
 */
function usePanelLeft(panel: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const away = (event: PointerEvent) => {
      const { activeElement: box } = document;
      if (!(event.target instanceof Node) || panel.current?.contains(event.target) === true) return;
      if (box instanceof HTMLInputElement && panel.current?.contains(box) === true) box.blur();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.preventDefault();
    };
    document.addEventListener("pointerdown", away, { capture: true });
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away, { capture: true });
      document.removeEventListener("keydown", escape);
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
  usePanelLeft(panel);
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
