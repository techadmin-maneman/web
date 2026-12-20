// The one way to choose a time of day, typed or tapped: a box with a clock at its end, "9:30 am", over a list of the
// quarter hours it opens, and Now first where the time may be this moment. Any minute may be typed, in either clock,
// "9:20 am" or "17:05"; with `quarters`, as a working day's hours are kept, the nearest quarter hour is taken once the
// box is left or on Enter, and words for no time give way to the time it had. The value
// in and out is the 24-hour clock's "09:30", "" while the box holds no time. WAI-ARIA's combobox: the arrow keys move
// in the list, Enter takes, Escape closes it and nothing else.

import { GLYPHS } from "@maneman/brand/icons";
import { apiNow } from "@maneman/web-kit/clock";
import { dayClock, indiaTimeOf } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { typedTime } from "@maneman/web-kit/typed";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { classes } from "./classes.ts";
import { TIMES } from "./date-words.ts";
import { TextInput, type FieldControl } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { useBeside } from "./useBeside.ts";
import styles from "./time-picker.module.css";

const QUARTER = 15;
const DAY = 24 * 60;

const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const timeAt = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Every quarter hour of the day from `earliest`. */
const quartersFrom = (earliest: string): string[] =>
  Array.from({ length: Math.ceil((DAY - minutesOf(earliest)) / QUARTER) }, (_, at) =>
    timeAt(minutesOf(earliest) + at * QUARTER),
  );

/** The place in `times` nearest a time. */
function nearest(times: readonly string[], time: string): number {
  const first = minutesOf(times[0] ?? "00:00");
  return Math.max(0, Math.min(times.length - 1, Math.round((minutesOf(time) - first) / QUARTER)));
}

const timeNow = (): string => indiaTimeOf(new Date(apiNow()).toISOString());

/** The list opens with the time it is nearest in its middle. */
function useShownInList(list: RefObject<HTMLElement | null>, at: number) {
  useLayoutEffect(() => {
    const panel = list.current;
    const option = panel?.querySelector<HTMLElement>(`[data-at="${String(at)}"]`);
    if (panel === null || option === null || option === undefined) return;
    panel.scrollTop = option.offsetTop - (panel.clientHeight - option.offsetHeight) / 2;
  }, [list, at]);
}

/** Escape with the list open closes it alone: not the drawer, nor the row being changed, that it stands in. */
function useEscapeCloses(box: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useLayoutEffect(() => {
    const element = box.current;
    if (!open || element === null) return undefined;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    element.addEventListener("keydown", escape);
    return () => {
      element.removeEventListener("keydown", escape);
    };
  });
}

interface TimeProps {
  /** "09:30" on the 24-hour clock; "" for none. */
  readonly value: string;
  readonly onTime: (time: string) => void;
  /** Offers Now first, where the time may be this moment's. */
  readonly now?: boolean;
  /** On the quarter hour alone and never empty: what is typed goes to the nearest, words for none to the time it had. */
  readonly quarters?: boolean;
  /** The first time the list offers, and the earliest taken with `quarters`. */
  readonly earliest?: string;
}

/** Now's place in the list, before the first quarter hour. */
const NOW = -1;

/** The box's words as they are typed, the list, and the option the arrow keys are on. */
function usePicking({ value, onTime, now = false, quarters = false, earliest = "00:00" }: TimeProps) {
  const [open, setOpen] = useState(false);
  // What is typed, until the box is left with a time in it.
  const [typed, setTyped] = useState<string | null>(null);
  const [settled, setSettled] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const times = quartersFrom(earliest);
  const read = typed === null ? null : typedTime(typed);
  const unread = typed !== null && typed.trim() !== "" && read === null;
  const near = nearest(times, read ?? (value === "" ? timeNow() : value));
  const kept = (time: string): string => (quarters ? (times[nearest(times, time)] ?? time) : time);
  const close = () => {
    setOpen(false);
    setAt(null);
  };
  /** The words as they stand taken: written as the app does, or left with why; `quarters` takes its time only here. */
  const settle = () => {
    if (quarters && read !== null) onTime(kept(read));
    if (quarters || !unread) setTyped(null);
    setSettled(true);
  };
  const choose = (index: number) => {
    setTyped(null);
    onTime(kept(index === NOW ? timeNow() : (times[index] ?? value)));
    close();
  };
  return {
    open,
    at,
    near,
    times,
    close,
    choose,
    show: () => {
      setOpen(true);
    },
    words: typed ?? (value === "" ? "" : dayClock(value)),
    unread,
    /** Said once the box is left, on Enter, or as its form is sent. */
    saysUnread: settled && unread,
    settle,
    type: (text: string) => {
      const time = typedTime(text);
      setTyped(text);
      setSettled(false);
      setAt(null);
      setOpen(true);
      if (!quarters) onTime(time ?? "");
    },
    leave: () => {
      close();
      settle();
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const by = event.key === "ArrowDown" ? 1 : -1;
        setOpen(true);
        setAt(at === null ? near : Math.max(now ? NOW : 0, Math.min(times.length - 1, at + by)));
      } else if (event.key === "Enter") {
        // With an option moved to, Enter takes it; with a time typed, the list closes and the form has the Enter, but
        // never with words for no time.
        if (at !== null || unread) event.preventDefault();
        if (at === null) {
          close();
          settle();
        } else choose(at);
      }
    },
  };
}

type Picking = ReturnType<typeof usePicking>;

/** The list beneath the box. The box keeps the keyboard: a press in the list never takes it, and its keys move in it. */
function TimeList(props: {
  id: string;
  picking: Picking;
  now: boolean;
  value: string;
  box: RefObject<HTMLElement | null>;
}) {
  const { id, picking, value } = props;
  const list = useRef<HTMLUListElement>(null);
  useBeside(true, props.box, list);
  useShownInList(list, picking.at ?? picking.near);
  const option = (index: number, time: string) => (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events -- the box's own keys take an option
    <li
      key={index}
      id={`${id}-${String(index)}`}
      role="option"
      data-at={index}
      aria-selected={index !== NOW && time === value}
      className={classes(styles.option, index === NOW && styles.now, index === picking.at && styles.at)}
      onClick={() => {
        picking.choose(index);
      }}
    >
      {index === NOW ? TIMES.now : dayClock(time)}
      {index === NOW && <span className={styles.detail}>{dayClock(time)}</span>}
    </li>
  );
  return (
    <ul
      ref={list}
      id={id}
      role="listbox"
      aria-label={TIMES.times}
      popover="manual"
      className={styles.list}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      {props.now && option(NOW, timeNow())}
      {picking.times.map((time, index) => option(index, time))}
    </ul>
  );
}

export function TimePicker({
  value,
  onTime,
  now = false,
  quarters,
  earliest,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...rest
}: TimeProps & Partial<FieldControl> & { readonly required?: boolean; readonly disabled?: boolean }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const picking = usePicking({ value, onTime, now, quarters, earliest });
  const { open, at, unread, saysUnread } = picking;
  const input = useRef<HTMLInputElement>(null);
  // Words for no time hold their form back, as the browser's own time box does.
  useLayoutEffect(() => {
    input.current?.setCustomValidity(unread ? TIMES.unread : "");
  }, [unread]);
  useEscapeCloses(box, open, picking.close);
  return (
    <div className={styles.box} ref={box}>
      <TextInput
        {...rest}
        ref={input}
        type="text"
        role="combobox"
        autoComplete="off"
        className={styles.input}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && at !== null ? `${id}-${String(at)}` : undefined}
        aria-describedby={saysUnread ? classes(describedBy, `${id}-unread`) : describedBy}
        aria-invalid={invalid ?? (saysUnread ? true : undefined)}
        value={picking.words}
        onClick={picking.show}
        onChange={(event) => {
          picking.type(event.target.value);
        }}
        onKeyDown={picking.onKeyDown}
        onBlur={picking.leave}
        onInvalid={picking.settle}
      />
      <Icon className={styles.icon} d={GLYPHS.clock} size="sm" />
      {open && <TimeList id={id} picking={picking} now={now} value={value} box={box} />}
      {saysUnread && (
        <p id={`${id}-unread`} role="alert" className={styles.unread}>
          {keptWhole(TIMES.unread)}
        </p>
      )}
    </div>
  );
}
