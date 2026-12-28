// The one way to choose a day, or with `month` a month: a box with a calendar at its end, "Sat 26 Dec", over one month's
// days (./DayPanel.tsx), in a sheet on a phone and, with `sheet`, in the phone apps. A day may be typed, "26 Dec" or
// "26/12", and is taken as the box is left or on Enter; with no year it is the nearest, or the next to come with `ahead`.
// The value in and out is "2026-12-26", or "2026-12", and "" for none. WAI-ARIA's combobox over a dialog: a press or
// Down opens it, Down goes on into it, and Escape closes it and nothing else. `pill` draws it as a filter's pill, which
// says `shown`. The calendar is a part of its own, fetched while the browser is idle. A period is a ./DateRange.tsx.

import { GLYPHS, ICONS } from "@maneman/brand/icons";
import { Suspense, useId, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import { BesideButton } from "./BesideButton.tsx";
import type { BoxWidth } from "./box-look.ts";
import type { FieldControl } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { lazyScreen } from "./lazyScreen.ts";
import { useIsPhone } from "./media.ts";
import { PickerBox, pickerLook } from "./PickerBox.tsx";
import { pillLook } from "./pill.ts";
import { useAfterPress } from "./useAfterPress.ts";
import { useEscapeCloses } from "./useEscapeCloses.ts";
import { usePickingDay, type DayProps, type PickingDay } from "./usePickingDay.ts";

const DayPopover = lazyScreen(() => import("./picker-panels.ts").then((module) => module.DayPopover));
const DaySheet = lazyScreen(() => import("./picker-panels.ts").then((module) => module.DaySheet));

interface PickerProps extends DayProps, Partial<FieldControl> {
  /** What the day is, over the sheet and read out, the box's own name where no Field gives it one: "Paid on". */
  readonly label: string;
  /** Always in a sheet, as the technician and client apps open every picker. */
  readonly sheet?: boolean;
}

function DayPill({ label, shown, sheet = false, disabled, id: given, ...props }: PickerProps & { shown?: string }) {
  const ownId = useId();
  const id = given ?? ownId;
  const picking = usePickingDay({ ...props, disabled });
  const words = picking.say(shown ?? picking.words);
  const days = { id: `${id}-days`, label, picking };
  return (
    <BesideButton
      button={{
        id,
        disabled,
        className: pillLook(false),
        "aria-describedby": props["aria-describedby"],
        "aria-invalid": props["aria-invalid"],
      }}
      label={`${label}: ${words}`}
      words={
        <>
          {words}
          <Icon d={ICONS.selectArrow} size="sm" />
        </>
      }
      sheet={sheet}
      inSheet={(close) => <DaySheet {...days} onChoose={picking.choose} onClose={close} />}
    >
      {(close, beside) => (
        <DayPopover
          {...days}
          at={beside}
          close={close}
          onChoose={(day) => {
            picking.choose(day);
            close();
          }}
        />
      )}
    </BesideButton>
  );
}

/** Hears the keyboard leave the box and the calendar both. */
function useLeft(
  whole: RefObject<HTMLElement | null>,
  input: RefObject<HTMLElement | null>,
  left: () => void,
): (event: FocusEvent) => void {
  const isIn = (at: EventTarget | null) => at instanceof Node && whole.current?.contains(at) === true;
  return (event) => {
    if (isIn(event.relatedTarget)) return;
    if (event.target === input.current) {
      left();
      return;
    }
    // As the months turn, the day the keyboard was on goes a moment before it is on another.
    queueMicrotask(() => {
      if (!isIn(document.activeElement)) left();
    });
  };
}

/** The calendar: beside the box, or in a sheet beneath a box of its own. */
function Opened(props: {
  readonly id: string;
  readonly label: string;
  readonly picking: PickingDay;
  readonly inSheet: boolean;
  readonly box: RefObject<HTMLElement | null>;
  readonly onLeave: () => void;
}) {
  const { inSheet, box, onLeave, ...days } = props;
  const { choose, close } = props.picking;
  return (
    <Suspense fallback={null}>
      {inSheet ? (
        <DaySheet {...days} onChoose={choose} onClose={close} />
      ) : (
        <DayPopover
          {...days}
          at={box}
          onChoose={(day) => {
            choose(day);
            onLeave();
          }}
        />
      )}
    </Suspense>
  );
}

function DayBox({
  label,
  sheet = false,
  id: given,
  width,
  required,
  disabled,
  ...props
}: PickerProps & {
  readonly width?: BoxWidth;
  readonly required?: boolean;
}) {
  const ownId = useId();
  const whole = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const inSheet = useIsPhone() || sheet || import.meta.env.MM_SHEETS === true;
  const picking = usePickingDay({ ...props, disabled });
  const { open, why, close, settle } = picking;
  // Words for no day, and a day outside its limits, hold their form back, as the browser's own date box does.
  useLayoutEffect(() => {
    input.current?.setCustomValidity(why ?? "");
  }, [why]);
  const backToBox = () => {
    close();
    input.current?.focus();
  };
  useEscapeCloses(whole, open && !inSheet, backToBox);
  const read = useAfterPress(whole, settle);
  const leave = useLeft(whole, input, () => {
    // A sheet is closed by itself alone: the keyboard leaves the box as it opens.
    if (!inSheet) close();
    read();
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (inSheet) picking.show();
      else picking.goIn();
    }
    // The calendar is no stop on the way to the next box.
    if (event.key === "Tab" && !inSheet) close();
    if (event.key !== "Enter") return;
    // A day typed is taken and the form has the Enter, but never with words for no day.
    if (!settle()) event.preventDefault();
    else if (!inSheet) close();
  };
  const panel = `${ownId}-days`;
  const days = { id: panel, label, picking };
  return (
    <div ref={whole} className={pickerLook(width ?? (props.month === true ? undefined : "date"))} onBlur={leave}>
      <PickerBox
        id={given ?? ownId}
        ref={input}
        icon={GLYPHS.calendar}
        words={inSheet && !picking.isTyped ? picking.say(picking.words) : picking.words}
        why={picking.said}
        unread={picking.unread}
        required={required}
        disabled={disabled}
        role="combobox"
        aria-label={given === undefined ? label : undefined}
        inputMode={inSheet ? "none" : undefined}
        aria-describedby={props["aria-describedby"]}
        aria-invalid={props["aria-invalid"]}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open && !inSheet ? panel : undefined}
        onType={(text) => {
          picking.type(text);
          // On a phone the sheet opens by a tap, and a keyboard typing in the form is left to it.
          if (!inSheet) picking.show();
        }}
        onClick={picking.show}
        onKeyDown={onKeyDown}
        onInvalid={settle}
      />
      {open && <Opened {...days} inSheet={inSheet} box={whole} onLeave={backToBox} />}
    </div>
  );
}

type BoxProps = Omit<Parameters<typeof DayBox>[0], "shown">;

export function DatePicker({
  pill = false,
  shown,
  ...props
}: BoxProps & {
  /** A filter's pill rather than a form's box. */
  readonly pill?: boolean;
  /** What the pill says, where that is not the day itself: "Week of 14 Dec". */
  readonly shown?: string;
}) {
  return pill ? <DayPill {...props} shown={shown} /> : <DayBox {...props} />;
}
