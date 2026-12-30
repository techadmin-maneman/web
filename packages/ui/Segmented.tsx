// One view of a few, side by side in one track: the chosen one raised out of it. For a switch between ways of showing
// the same thing, as a day or a week, or a reply or a note; a filter with counts is a ToggleButton.
//
//   <Segmented label="Show" options={[["day", "Day"], ["week", "Week"]]} value={view} onChange={setView} />
//
// An option may carry how many it holds, boxed beside its words: ["issues", "Issues", 2]. Where a page calls its choices
// toggles, as the public site's do, `pressed` says each as a button pressed while it is shown, in a labelled group, and
// each is a Tab stop; the others are radios, with a browser's own keys (./useRadioKeys.ts).

import { quantity } from "@maneman/web-kit/figures";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import { slideFrom } from "./slide.ts";
import { useRadioKeys } from "./useRadioKeys.ts";
import styles from "./segmented.module.css";

/** The tile slides from the option left to the one chosen, taking its width as it goes: options on two rows differ in it. */
function useSlide(track: RefObject<HTMLDivElement | null>, value: string | null) {
  const last = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const chosen = track.current?.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"]') ?? null;
    const left = last.current;
    last.current = chosen;
    slideFrom(left, chosen);
  }, [track, value]);
}

const countLook = typeLook("caption", classes(strong, styles.count));

/** How many an option holds, or nothing where none: `drawn` is given it in words. */
const counted = (count: number | undefined, drawn: (many: string) => ReactNode) =>
  count !== undefined && count > 0 && drawn(quantity(count));

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  names,
  pressed = false,
  disabled = false,
  busy = false,
  className,
}: {
  /** What the choice is, read out. */
  readonly label: string;
  /** Each option's value and its words, in order, and how many it holds where that is worth a glance. */
  readonly options: readonly (readonly [T, string] | readonly [T, string, number])[];
  /** Null while neither is chosen, where one has to be. */
  readonly value: T | null;
  readonly onChange: (value: T) => void;
  /** What each option is called aloud, where its words are short of it: "III" said as "Stage III, A clear M". */
  readonly names?: Readonly<Partial<Record<T, string>>>;
  /** Each option a toggle button, pressed while it is shown, rather than a radio. */
  readonly pressed?: boolean;
  /** While a save made in what it shows is on its way, whose answer is told there. It looks as it did. */
  readonly disabled?: boolean;
  /** While the option pressed is on its way: said of the group, and a press does nothing, the keyboard staying on it. */
  readonly busy?: boolean;
  readonly className?: string | undefined;
}) {
  const keys = useRadioKeys();
  useSlide(keys.ref, value);
  return (
    <div
      {...keys}
      className={classes(styles.track, className)}
      role={pressed ? "group" : "radiogroup"}
      aria-label={label}
      aria-busy={busy || undefined}
    >
      <div className={styles.rows}>
        {options.map(([each, words, count]) => (
          <button
            key={each}
            type="button"
            disabled={disabled}
            aria-label={names?.[each]}
            {...(pressed ? { "aria-pressed": each === value } : { role: "radio", "aria-checked": each === value })}
            className={typeLook("secondary", styles.segment)}
            onClick={() => {
              if (!busy) onChange(each);
            }}
          >
            <span className={classes(styles.words, each === value && strong)} data-words={words}>
              {words}
            </span>
            {counted(count, (many) => (
              <span className={countLook}>{many}</span>
            ))}
          </button>
        ))}
      </div>
      <div className={styles.widest} aria-hidden="true">
        {options.map(([each, words, count]) => (
          <div key={each} className={typeLook("secondary", styles.room)}>
            <span className={styles.words} data-words={words} />
            {counted(count, (many) => (
              <span className={countLook} data-count={many} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
