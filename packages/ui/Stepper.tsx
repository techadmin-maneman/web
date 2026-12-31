// A count to set a step at a time (docs/prompts/tech-redesign.md, "Consumables"): minus, the figure, plus. It stops at
// its least and its most, each key named for what it does to what, and the figure said whenever it changes. A key held
// down goes on stepping, and one at its limit says it is unavailable but keeps the keyboard's focus. With `onType`, the
// figure is a button that turns into a box to type it in.

import { ICONS } from "@maneman/brand/icons";
import { useEffect, useId, useRef, useState } from "react";
import { classes } from "./classes.ts";
import { NumberInput } from "./figure-box.tsx";
import { Icon } from "./Icon.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { typeLook } from "./type.ts";
import { useRepeats } from "./useRepeats.ts";
import styles from "./stepper.module.css";

/** How far a key moves the count, and the least and the most it may reach. */
export interface Steps {
  readonly step: number;
  readonly min: number;
  readonly max: number;
}

/**
 * `value` moved one step, landing on the step's own figures (12 ml in fives goes up to 15 and down to 10), and kept
 * between the least and the most. A key pressed at or past its limit moves nothing: a count already above the most, as
 * a visit can expect more than a kit holds, is never pulled down by plus.
 */
export function stepped(value: number, by: 1 | -1, { step, min, max }: Steps): number {
  if ((by > 0 && value >= max) || (by < 0 && value <= min)) return value;
  const next = by > 0 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step;
  return Math.min(max, Math.max(min, next));
}

/** The figure, which rolls the way it went as it changes. */
function Rolling({ value }: { readonly value: number }) {
  const [was, setWas] = useState({ value, way: "" });
  if (was.value !== value) setWas({ value, way: value > was.value ? "up" : "down" });
  return (
    <span key={value} className={styles.rolling} data-way={was.way}>
      {value}
    </span>
  );
}

/** The figure as a button; pressed, a box to type it in, which counts once it is left or sent with Enter. */
function TypedFigure(props: {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly label: string;
  readonly saidId: string;
  readonly onType: (value: number) => void;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The keyboard goes back to the figure where a key ended the typing, not where a press elsewhere did.
  const [byKey, setByKey] = useState(false);
  useEffect(() => {
    if (typing === null && byKey) button.current?.focus();
  }, [typing, byKey]);
  const end = (keep: boolean, key: boolean) => {
    if (typing === null) return;
    const typed = Number.parseInt(typing, 10);
    setByKey(key);
    setTyping(null);
    if (!keep || !Number.isFinite(typed)) return;
    const within = Math.min(props.max, Math.max(props.min, typed));
    if (within !== props.value) props.onType(within);
  };
  if (typing === null)
    return (
      <button
        ref={button}
        type="button"
        className={typeLook("section", classes(styles.figure, styles.typed))}
        aria-label={props.label}
        aria-describedby={props.saidId}
        onClick={() => {
          setTyping(String(props.value));
        }}
      >
        <Rolling value={props.value} />
      </button>
    );
  return (
    <NumberInput
      autoFocus
      className={classes(styles.figure, styles.typing)}
      aria-label={props.label}
      inputMode="numeric"
      min={props.min}
      max={Number.isFinite(props.max) ? props.max : undefined}
      value={typing}
      onChange={(event) => {
        setTyping(event.target.value);
      }}
      onFocus={(event) => {
        event.target.select();
      }}
      onBlur={() => {
        end(true, false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        // The figure alone: not the form it stands in, nor the sheet.
        event.preventDefault();
        event.stopPropagation();
        end(event.key === "Enter", true);
      }}
    />
  );
}

/** One end's key: a step at a press, and more for as long as it is held. */
function Key(props: {
  readonly icon: string;
  readonly label: string;
  readonly saidId: string;
  readonly ended: boolean;
  readonly onStep: () => void;
}) {
  const repeats = useRepeats(props.onStep, props.ended);
  return (
    <button
      type="button"
      className={styles.key}
      aria-label={props.label}
      aria-describedby={props.saidId}
      aria-disabled={props.ended}
      {...repeats}
    >
      <Icon d={props.icon} size="sm" />
    </button>
  );
}

interface Count {
  readonly value: number;
  readonly onChange: (value: number) => void;
  readonly step?: number;
  readonly min?: number;
  readonly max?: number;
  /** What each key does, for a screen reader: "One less tape strip". */
  readonly lessLabel: string;
  readonly moreLabel: string;
  /** The count in words, said as it changes: "Tape strips, 3". */
  readonly said: string;
  readonly className?: string | undefined;
}

/** The figure typed, kept between the least and the most, and the name of the button and the box it is typed in. */
interface Typed {
  readonly onType: (value: number) => void;
  readonly typeLabel: string;
}

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  lessLabel,
  moreLabel,
  said,
  onType,
  typeLabel,
  className,
}: Count & (Typed | { readonly onType?: undefined; readonly typeLabel?: undefined })) {
  const saidId = useId();
  const change = (by: 1 | -1) => {
    const next = stepped(value, by, { step, min, max });
    if (next !== value) onChange(next);
  };
  return (
    <span className={classes(styles.stepper, className)}>
      <Key
        icon={ICONS.minus}
        label={lessLabel}
        saidId={saidId}
        ended={value <= min}
        onStep={() => {
          change(-1);
        }}
      />
      {onType === undefined ? (
        <span className={typeLook("section", styles.figure)} aria-hidden="true">
          <Rolling value={value} />
        </span>
      ) : (
        <TypedFigure value={value} min={min} max={max} label={typeLabel} saidId={saidId} onType={onType} />
      )}
      <Key
        icon={ICONS.plus}
        label={moreLabel}
        saidId={saidId}
        ended={value >= max}
        onStep={() => {
          change(1);
        }}
      />
      <VisuallyHidden id={saidId} role="status">
        {said}
      </VisuallyHidden>
    </span>
  );
}
