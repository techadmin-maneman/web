// What a day's box or pill opens (./DatePicker.tsx): one month's days, or the year's months where it asks for a month.
// Beside its box, or in a sheet, or beside a pill, beneath a box of its own to type in.

import { GLYPHS } from "@maneman/brand/icons";
import { useRef, type MouseEvent, type RefObject } from "react";
import { BesidePanel } from "./BesidePanel.tsx";
import { Calendar } from "./Calendar.tsx";
import { CalendarMonths } from "./CalendarMonths.tsx";
import { monthOf } from "./calendar-days.ts";
import { PickerBox } from "./PickerBox.tsx";
import { Sheet } from "./Sheet.tsx";
import type { PickingDay } from "./usePickingDay.ts";
import { CLOSE } from "./words.ts";
import styles from "./day-panel.module.css";

interface PanelProps {
  readonly picking: PickingDay;
  readonly label: string;
  /** Takes the day pressed, and closes what the calendar stands in. */
  readonly onChoose: (day: string) => void;
}

/** A press in the calendar leaves the keyboard in the box. */
const keepBox = (event: MouseEvent) => {
  event.preventDefault();
};

function Days({ picking, onChoose }: Omit<PanelProps, "label">) {
  const { drawn, today, limits, say, into } = picking;
  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- only where a press leaves the keyboard
    <div onMouseDown={keepBox}>
      {picking.month ? (
        <CalendarMonths chosen={drawn} today={monthOf(today)} limits={limits} say={say} into={into} onPick={onChoose} />
      ) : (
        <Calendar
          one
          range={{ from: drawn, to: drawn }}
          looking={picking.looking}
          today={today}
          months={1}
          limits={limits}
          say={say}
          into={into}
          onPick={onChoose}
        />
      )}
    </div>
  );
}

/** The box to type in and the calendar beneath it; Enter takes what is typed and closes. */
function TypedDays({ id, close, ...props }: PanelProps & { readonly id: string; readonly close: () => void }) {
  const { picking, label } = props;
  return (
    <div className={styles.typed}>
      <PickerBox
        id={`${id}-typed`}
        icon={GLYPHS.calendar}
        aria-label={label}
        words={picking.words}
        why={picking.said}
        onType={picking.type}
        onBlur={picking.settle}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            picking.goIn();
          }
          if (event.key !== "Enter") return;
          // Taken here, and not sent with the form the box stands in.
          event.preventDefault();
          if (picking.settle()) close();
        }}
      />
      <Days picking={picking} onChoose={props.onChoose} />
    </div>
  );
}

/** The calendar beside its box, which keeps the keyboard; or beside a pill, given its `close`, beneath a box to type in. */
export function DayPopover({
  id,
  at,
  close,
  ...days
}: PanelProps & {
  readonly id: string;
  readonly at: RefObject<HTMLElement | null>;
  readonly close?: () => void;
}) {
  if (import.meta.env.MM_SHEETS === true) return null;
  return (
    <BesidePanel id={id} at={at} label={days.label} className={styles.beside}>
      {close === undefined ? <Days {...days} /> : <TypedDays {...days} id={id} close={close} />}
    </BesidePanel>
  );
}

/** The calendar in a sheet, beneath a box to type in. */
export function DaySheet({
  id,
  onClose,
  onChoose,
  ...days
}: PanelProps & { readonly id: string; readonly onClose: () => void }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  return (
    <Sheet
      ref={sheet}
      title={days.label}
      closeLabel={days.picking.say(CLOSE)}
      onClose={() => {
        // Closed with words typed in it, by its cross or a drag, they are read as when a box is left.
        days.picking.settle();
        onClose();
      }}
    >
      <TypedDays
        {...days}
        id={id}
        close={close}
        onChoose={(day) => {
          onChoose(day);
          close();
        }}
      />
    </Sheet>
  );
}
