// The one way to choose a time of day, typed or tapped: a box with a clock at its end, "Choose a time" and then "9:30 am",
// over a grid of the quarter hours (./TimeGrid.tsx), in a sheet on a phone. The end of a stretch of time, given its
// `start`, says how long it is as well, "1:00 pm" and "1 h 30 min". Any minute may be typed, in either clock, "9:20 am" or
// "17:05"; with `quarters`, as a working day's hours are kept, the nearest quarter hour is taken once the box is left or
// on Enter, and words for no time give way to the time it had. The value in and out is the 24-hour clock's "09:30", ""
// while the box holds no time. WAI-ARIA's combobox over a grid: the arrow keys move in it, Enter takes, Escape closes it
// and nothing else. The grid is a part of its own, fetched while the browser is idle.

import { GLYPHS } from "@maneman/brand/icons";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { Suspense, useId, useLayoutEffect, useRef, type ComponentProps, type FocusEvent, type RefObject } from "react";
import { classes } from "./classes.ts";
import { TIMES } from "./date-words.ts";
import { TextInput, type FieldControl } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { lazyScreen } from "./lazyScreen.ts";
import { useIsPhone } from "./media.ts";
import { timeAt } from "./times-of-day.ts";
import { usePickingTime, type PickingTime, type TimeProps } from "./usePickingTime.ts";
import { typeLook } from "./type.ts";
import styles from "./time-picker.module.css";

const TimePopover = lazyScreen(() => import("./picker-panels.ts").then((module) => module.TimePopover));
const TimeSheet = lazyScreen(() => import("./picker-panels.ts").then((module) => module.TimeSheet));

/** Escape with the grid open closes it alone: not the drawer, nor the row being changed, that it stands in. */
function useEscapeCloses(box: RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useLayoutEffect(() => {
    const element = box.current;
    if (!open || element === null) return undefined;
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
      element.querySelector("input")?.focus();
    };
    element.addEventListener("keydown", escape);
    return () => {
      element.removeEventListener("keydown", escape);
    };
  });
}

/** The box: the time as it is written or typed, how long it is from its start, the clock, and why it cannot be read. */
function TimeBox({
  id,
  picking,
  long,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...rest
}: Omit<ComponentProps<typeof TextInput>, "id" | "value" | "onChange"> & {
  readonly id: string;
  readonly picking: PickingTime;
  readonly long: string | null;
}) {
  const { saysUnread } = picking;
  return (
    <div className={styles.box}>
      <TextInput
        {...rest}
        id={id}
        type="text"
        autoComplete="off"
        placeholder={TIMES.choose}
        className={styles.input}
        aria-describedby={
          classes(describedBy, long !== null && `${id}-long`, saysUnread && `${id}-unread`) || undefined
        }
        aria-invalid={invalid ?? (saysUnread ? true : undefined)}
        value={picking.words}
        onChange={(event) => {
          picking.type(event.target.value);
        }}
      />
      {long !== null && (
        <span id={`${id}-long`} className={typeLook("body", styles.long)}>
          {keptWhole(long)}
        </span>
      )}
      <Icon className={styles.icon} d={GLYPHS.clock} size="sm" />
      {saysUnread && (
        <p id={`${id}-unread`} role="alert" className={typeLook("secondary", styles.unread)}>
          {keptWhole(TIMES.unread)}
        </p>
      )}
    </div>
  );
}

/** How long from its start, where the time is after it and not being typed. */
function longOf({ start, chosen }: PickingTime): string | null {
  return start === null || chosen === null || chosen <= start ? null : TIMES.long(chosen - start);
}

/** The grid: beside the box, or on a phone in a sheet beneath a box of its own, which a tap there types in. */
function Opened(props: {
  readonly id: string;
  readonly label: string;
  readonly phone: boolean;
  readonly picking: PickingTime;
  readonly now: boolean;
  readonly box: RefObject<HTMLElement | null>;
  readonly onChoose: (time: string) => void;
}) {
  const { label, phone, box, ...grid } = props;
  const { picking } = props;
  return (
    <Suspense fallback={null}>
      {phone ? (
        <TimeSheet {...grid} title={label}>
          {(done) => (
            <TimeBox
              id={`${props.id}-typed`}
              aria-label={label}
              picking={picking}
              long={longOf(picking)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                // Taken here, and not sent with the form the box stands in.
                event.preventDefault();
                picking.settle();
                if (!picking.unread) done();
              }}
            />
          )}
        </TimeSheet>
      ) : (
        <TimePopover {...grid} box={box} />
      )}
    </Suspense>
  );
}

export function TimePicker({
  label,
  value,
  onTime,
  now = false,
  quarters,
  earliest,
  start,
  id: given,
  ...control
}: TimeProps &
  Partial<FieldControl> & {
    /** What the time is, over the sheet it opens on a phone: "Started". */
    readonly label: string;
    readonly required?: boolean;
    readonly disabled?: boolean;
  }) {
  const id = useId();
  const whole = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const phone = useIsPhone();
  const picking = usePickingTime({ value, onTime, quarters, earliest, start }, phone);
  const { open, at, unread, settle, close } = picking;
  // Words for no time hold their form back, as the browser's own time box does.
  useLayoutEffect(() => {
    input.current?.setCustomValidity(unread ? TIMES.unread : "");
  }, [unread]);
  useEscapeCloses(whole, open && !phone, close);
  const leave = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && whole.current?.contains(event.relatedTarget) === true) return;
    // A sheet is closed by itself alone: the keyboard leaves the box as it opens.
    if (!phone) close();
    settle();
  };
  const choose = (time: string) => {
    picking.choose(time);
    if (phone) return;
    close();
    input.current?.focus();
  };
  const grid = open && !phone ? `${id}-grid` : undefined;
  return (
    <div ref={whole} className={styles.whole} onBlur={leave}>
      <TimeBox
        {...control}
        id={given ?? id}
        ref={input}
        picking={picking}
        long={longOf(picking)}
        role="combobox"
        inputMode={phone ? "none" : undefined}
        aria-haspopup={phone ? "dialog" : "grid"}
        aria-expanded={open}
        aria-controls={grid}
        aria-activedescendant={grid !== undefined && at !== null ? `${grid}-${String(at)}` : undefined}
        onClick={picking.show}
        onKeyDown={(event) => {
          picking.move(event);
          // Past a time typed, Tab goes on to the next box; with none typed, into what stands beneath the grid.
          if (event.key === "Tab" && picking.words !== "" && picking.chosen === null) close();
          if (event.key !== "Enter") return;
          // With a time moved to, Enter takes it; with one typed, the grid closes and the form has the Enter, but never
          // with words for no time.
          if (at !== null || unread) event.preventDefault();
          if (at !== null) choose(timeAt(at));
          else {
            close();
            settle();
          }
        }}
        onInvalid={settle}
      />
      {open && (
        <Opened
          id={`${id}-grid`}
          label={label}
          phone={phone}
          picking={picking}
          now={now}
          box={whole}
          onChoose={choose}
        />
      )}
    </div>
  );
}
