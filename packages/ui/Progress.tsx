// How far along something is, drawn as a line: a visit's steps as segments, those done and the one now in the titles'
// ink, the rest on the track; or one line filling, as pieces scanned or a wait counting, gliding from one place to the
// next. Its words stand over it, or beside it where the screen has its own, so a screen reader hears them once and not
// the line; a line whose words are nowhere on the screen says them itself (`said`).

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./progress.module.css";

export type StepState = "done" | "current" | "todo";

/** A line, with its words over it where it has them. */
function worded(words: string | undefined, className: string | undefined, line: (look?: string) => ReactNode) {
  if (words === undefined) return line(className);
  return (
    <span className={classes(styles.worded, className)}>
      <span className={typeLook("secondary")}>{words}</span>
      {line()}
    </span>
  );
}

export function StepProgress({
  steps,
  words,
  className,
}: {
  /** Each step's state, in the visit's order. */
  readonly steps: readonly StepState[];
  /** Over the line: "Step 2 of 4". */
  readonly words?: string;
  readonly className?: string | undefined;
}) {
  return worded(words, className, (look) => (
    <span className={classes(styles.steps, look)} aria-hidden="true">
      {steps.map((state, index) => (
        <span key={index} className={classes(styles.segment, state !== "done" && styles[state])} data-state={state} />
      ))}
    </span>
  ));
}

/** Each step's state when the steps go in order and `current` (from 0) is the one under way; past the end, all done. */
export function stepStates(total: number, current: number): StepState[] {
  return Array.from({ length: total }, (_, index) => {
    if (index < current) return "done";
    return index === current ? "current" : "todo";
  });
}

/** A line filling to `value`, a share from 0 to 1: the strong ink, or the metal for the one thing a screen marks. */
export function ProgressLine({
  value,
  tone = "strong",
  words,
  said,
  className,
}: {
  readonly value: number;
  readonly tone?: "strong" | "accent";
  /** Over the line: "Step 2 of 4". */
  readonly words?: string;
  /** What fills and how far, for a screen reader, where nothing on the screen says it. */
  readonly said?: { readonly label: string; readonly text: string };
  readonly className?: string | undefined;
}) {
  const at = Math.round(Math.min(1, Math.max(0, value)) * 1000) / 10;
  return worded(words, className, (look) => (
    <span
      className={classes(styles.track, look)}
      {...(said === undefined
        ? { "aria-hidden": true }
        : { role: "progressbar", "aria-label": said.label, "aria-valuenow": at, "aria-valuetext": said.text })}
    >
      <span
        ref={(fill) => {
          // Through the CSSOM, which the policy allows where it refuses a style attribute; there before the first paint.
          fill?.style.setProperty("--local-at", `${String(at)}%`);
        }}
        className={classes(styles.fill, tone === "accent" && styles.accent)}
      />
    </span>
  ));
}
