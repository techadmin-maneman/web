// One view of a few, side by side in one track: the chosen one raised out of it. For a switch between ways of showing
// the same thing, as a day or a week, or a reply or a note; a filter with counts is a ToggleButton.
//
//   <Segmented label="Show" options={[["day", "Day"], ["week", "Week"]]} value={view} onChange={setView} />
//
// An option may carry how many it holds, boxed beside its words: ["issues", "Issues", 2]. Where a page calls its choices
// toggles, as the public site's do, `pressed` says each as a button pressed while it is shown, in a labelled group, and
// each is a Tab stop; the others are radios, with a browser's own keys (./useRadioKeys.ts).

import { quantity } from "@maneman/web-kit/figures";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import { useRadioKeys } from "./useRadioKeys.ts";
import styles from "./segmented.module.css";

/** The tile slides from the option left to the one chosen. */
function useSlide(track: RefObject<HTMLDivElement | null>, value: string | null) {
  const left = useRef<number | null>(null);
  useLayoutEffect(() => {
    const chosen = track.current?.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"]');
    const from = left.current;
    left.current = chosen?.offsetLeft ?? null;
    if (from === null || !chosen || from === chosen.offsetLeft || typeof chosen.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const by = `translateX(${String(from - chosen.offsetLeft)}px)`;
    chosen.animate([{ transform: by }, { transform: "none" }], {
      duration: 160,
      easing: "ease-out",
      pseudoElement: "::before",
    });
  }, [track, value]);
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  names,
  pressed = false,
  disabled = false,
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
    >
      {options.map(([each, words, count]) => (
        <button
          key={each}
          type="button"
          disabled={disabled}
          aria-label={names?.[each]}
          {...(pressed ? { "aria-pressed": each === value } : { role: "radio", "aria-checked": each === value })}
          className={typeLook("secondary", styles.segment)}
          onClick={() => {
            onChange(each);
          }}
        >
          <span className={classes(styles.words, each === value && strong)} data-words={words}>
            {words}
          </span>
          {count !== undefined && count > 0 && (
            <span className={typeLook("caption", classes(strong, styles.count))}>{quantity(count)}</span>
          )}
        </button>
      ))}
    </div>
  );
}
