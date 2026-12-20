// The one way to choose a period from one day to another, as a filter's pill or a form's box showing its two days: "23
// Aug to 21 Sep". It opens presets, the two days to type and a calendar (./DateRangePanel.tsx): two months side by side
// in a popover, or one month in a sheet on a phone and, with `sheet`, in the phone apps. What it opens is a part of its
// own, fetched while the browser is idle, so a page with a table on it never waits for a calendar.

import { plainDate } from "@maneman/web-kit/plain-date";
import { Suspense, useContext, useState, type ButtonHTMLAttributes, type ComponentProps, type ReactNode } from "react";
import { Field, RefusedBoxes, type FieldControl } from "./Field.tsx";
import { lazyScreen } from "./lazyScreen.ts";
import { useIsPhone } from "./media.ts";
import { Popover } from "./Popover.tsx";
import { DATES } from "./date-words.ts";
import type { RangeProps } from "./useChoosingDays.ts";
import styles from "./date-range.module.css";

const RangePopover = lazyScreen(() => import("./DateRangePanel.tsx").then((module) => module.RangePopover));
const RangeSheet = lazyScreen(() => import("./DateRangePanel.tsx").then((module) => module.RangeSheet));

/** The button and, while open, the sheet it opens on a phone. */
function InSheet(
  props: RangeProps & { button: ButtonHTMLAttributes<HTMLButtonElement>; name: string; words: ReactNode },
) {
  const { button, name, words, ...rest } = props;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        {...button}
        type="button"
        aria-label={name}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
        }}
      >
        {words}
      </button>
      {open && (
        <Suspense fallback={null}>
          <RangeSheet
            {...rest}
            onClose={() => {
              setOpen(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

export function DateRange({
  look = "pill",
  sheet = false,
  control,
  disabled = false,
  ...props
}: RangeProps & {
  /** A filter's pill, or a form's box, given what its Field gives a control. */
  readonly look?: "pill" | "line";
  /** Always in a sheet, as the technician and client apps open every picker. */
  readonly sheet?: boolean;
  readonly control?: Partial<FieldControl> & { readonly autoFocus?: boolean };
  readonly disabled?: boolean;
}) {
  const phone = useIsPhone();
  const { range, shown = plainDate, say = (text: string) => text } = props;
  const end = (day: string, name: string) =>
    day === "" ? <span className={styles.empty}>{say(name)}</span> : <span>{shown(day)}</span>;
  const words = (
    <>
      {end(range.from, DATES.from)}
      <span className={styles.until}>{say(DATES.until)}</span>
      {end(range.to, DATES.to)}
    </>
  );
  const said = [
    range.from === "" ? say(DATES.from) : shown(range.from),
    range.to === "" ? say(DATES.to) : shown(range.to),
  ];
  const name = `${props.label}: ${said.join(` ${say(DATES.until)} `)}`;
  // A form's grid gives its box one cell, as a date's has (./forms.module.css).
  const box = look === "pill" ? { className: styles.pill } : { className: styles.line, "data-period": "" };
  const button = { ...control, disabled, ...box };
  if (phone || sheet) return <InSheet {...props} button={button} name={name} words={words} />;
  return (
    <Popover
      bare={button}
      align="start"
      label={name}
      button={words}
      className={look === "line" ? styles.whole : undefined}
    >
      {(close, beside) => (
        <Suspense fallback={null}>
          <RangePopover {...props} beside={beside} close={close} />
        </Suspense>
      )}
    </Popover>
  );
}

/** A form's period, its name above it and beneath it what the API refused of either day, by the names it refuses by. */
export function DateRangeField({
  label = DATES.dates,
  error = null,
  boxes = [],
  autoFocus,
  className,
  ...range
}: Omit<ComponentProps<typeof DateRange>, "label" | "look" | "control"> & {
  readonly label?: string;
  readonly error?: string | null;
  /** The two days' names in a form that sets RefusedBoxes (./Field.tsx). */
  readonly boxes?: readonly string[];
  readonly autoFocus?: boolean;
  readonly className?: string | undefined;
}) {
  const refusedOf = useContext(RefusedBoxes);
  const refused = boxes.map(refusedOf).find((words) => words !== null);
  return (
    <Field label={label} error={error ?? refused ?? null} className={className}>
      {(control) => <DateRange ahead {...range} look="line" label={label} control={{ ...control, autoFocus }} />}
    </Field>
  );
}
