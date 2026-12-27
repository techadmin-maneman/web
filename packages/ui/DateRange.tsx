// The one way to choose a period from one day to another: a filter's pill, "Any join date" and then "Joined last 7
// days" with a cross that clears it, or a form's box, "Choose dates" and then "Mon 25 to Wed 27 Oct" with how many days
// that is. It opens quick picks, the two days to type and a calendar (./DateRangePanel.tsx): two months side by side in
// a popover, or one month in a sheet on a phone and, with `sheet`, in the phone apps. What it opens is a part of its
// own, fetched while the browser is idle, so a page with a table on it never waits for a calendar.

import { GLYPHS, ICONS } from "@maneman/brand/icons";
import {
  Suspense,
  useContext,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
} from "react";
import { NONE } from "./calendar-days.ts";
import { BesideButton } from "./BesideButton.tsx";
import { classes } from "./classes.ts";
import { DATES } from "./date-words.ts";
import { Field, RefusedBoxes, type FieldControl } from "./Field.tsx";
import { DrawerChanged } from "./hold-open.ts";
import { Icon } from "./Icon.tsx";
import { lazyScreen } from "./lazyScreen.ts";
import { useIsPhone } from "./media.ts";
import { daysIn, filterWords, formWords, namedWords, realDays } from "./period-words.ts";
import { crossLook, crossMark, holdingLook, insideLook } from "./pill.ts";
import type { RangeProps } from "./useChoosingDays.ts";
import { typeLook } from "./type.ts";
import styles from "./date-range.module.css";

const RangePopover = lazyScreen(() => import("./picker-panels.ts").then((module) => module.RangePopover));
const RangeSheet = lazyScreen(() => import("./picker-panels.ts").then((module) => module.RangeSheet));

interface Opening extends RangeProps {
  /** Always in a sheet, as the technician and client apps open every picker. */
  readonly sheet?: boolean;
}

/** The button, its name read out, and what it shows. */
interface Opener {
  readonly button: ButtonHTMLAttributes<HTMLButtonElement>;
  readonly name: string;
  readonly words: ReactNode;
}

/** The button and, while open, the sheet it opens on a phone. */
function InSheet(props: RangeProps & Opener) {
  const { button, name, words, ...rest } = props;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        {...button}
        type="button"
        aria-label={name}
        aria-haspopup="dialog"
        aria-expanded={open}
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

/** The button and what it opens: a sheet on a phone, a popover beside it elsewhere. */
function Opens({ sheet = false, ...props }: Opening & Opener & { readonly className?: string | undefined }) {
  const phone = useIsPhone();
  const { button, name, words, className, ...range } = props;
  if (phone || sheet) return <InSheet {...range} button={button} name={name} words={words} />;
  return (
    <BesideButton button={button} label={name} words={words} className={className}>
      {(close, beside) => (
        <Suspense fallback={null}>
          <RangePopover {...range} beside={beside} close={close} />
        </Suspense>
      )}
    </BesideButton>
  );
}

const asGiven = (text: string): string => text;

/**
 * A filter's period. With `named`, its pill says its name before its days, "Joined last 7 days", as a page with more
 * than one day to a row needs; one whose days are always chosen (`whole`) has nothing to clear.
 */
export function DateRange({
  any = DATES.any,
  named = false,
  ...props
}: Opening & {
  /** The pill's words while no day is chosen: "Any join date". */
  readonly any?: string;
  readonly named?: boolean;
}) {
  const { label, range, whole = false, cleared = NONE, say = asGiven } = props;
  const pill = useRef<HTMLDivElement>(null);
  const days = named ? namedWords(label, range, props) : filterWords(realDays(range), props);
  const words = say(days ?? any);
  const on = range.from !== "" || range.to !== "";
  const clears = on && !whole;
  return (
    <div ref={pill} className={holdingLook(on)}>
      <Opens
        {...props}
        button={{ className: insideLook }}
        className={styles.opens}
        name={words.startsWith(label) ? words : `${label}: ${words}`}
        words={
          <>
            {words}
            {!clears && <Icon d={ICONS.selectArrow} size="sm" />}
          </>
        }
      />
      {clears && (
        <button
          type="button"
          className={crossLook}
          aria-label={`${say(DATES.clear)}: ${words}`}
          onClick={() => {
            props.onRange(cleared);
            // The cross goes with the days, so the keyboard goes to the button beside it.
            pill.current?.querySelector("button")?.focus();
          }}
        >
          <span className={crossMark}>
            <Icon d={ICONS.cross} size="xs" />
          </span>
        </button>
      )}
    </div>
  );
}

/** A form's box: its days, how many they are, and a calendar's mark, the last two giving way where it is narrow. */
function DaysBox({
  control,
  disabled,
  ...props
}: Opening & {
  readonly control: FieldControl & { readonly autoFocus?: boolean | undefined };
  readonly disabled: boolean;
}) {
  const { label, range, say = asGiven } = props;
  const changed = useContext(DrawerChanged);
  const [waiting, setWaiting] = useState<string | null>(null);
  const shown = waiting === null ? realDays(range) : { from: waiting, to: "" };
  const chosen = formWords(shown);
  const words = say(chosen ?? DATES.choose);
  const count = shown.from === "" || shown.to === "" ? 1 : daysIn(shown);
  const days = count > 1 ? say(DATES.days(count)) : null;
  return (
    <Opens
      {...props}
      onRange={(days) => {
        changed();
        props.onRange(days);
      }}
      onWaiting={setWaiting}
      button={{ ...control, disabled, className: typeLook("body", styles.line) }}
      className={styles.whole}
      name={`${label}: ${words}${days === null ? "" : `, ${days}`}`}
      words={
        <>
          <span className={styles.said}>
            <span className={classes(styles.words, chosen === null && styles.empty)}>{words}</span>
            {days !== null && <span className={styles.count}>{days}</span>}
          </span>
          <Icon d={GLYPHS.calendar} size="sm" />
        </>
      }
    />
  );
}

/** A form's period, its name above it and beneath it what the API refused of either day, by the names it refuses by. */
export function DateRangeField({
  label = DATES.dates,
  error = null,
  boxes = [],
  autoFocus,
  disabled = false,
  className,
  ...range
}: Omit<ComponentProps<typeof DaysBox>, "label" | "control" | "disabled" | "onWaiting"> & {
  readonly label?: string;
  readonly error?: string | null;
  /** The names the period is refused by in a form that sets RefusedBoxes (./Field.tsx): each day's, and neither's. */
  readonly boxes?: readonly string[];
  readonly autoFocus?: boolean;
  readonly disabled?: boolean;
  readonly className?: string | undefined;
}) {
  const refusedOf = useContext(RefusedBoxes);
  const refused = boxes.map(refusedOf).find((words) => words !== null);
  return (
    <Field label={label} error={error ?? refused ?? null} className={className}>
      {(control) => (
        <div data-period>
          <DaysBox ahead {...range} label={label} disabled={disabled} control={{ ...control, autoFocus }} />
        </div>
      )}
    </Field>
  );
}
