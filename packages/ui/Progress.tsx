// How far along something is, drawn as a line: a visit's steps as segments, those done and the one now in the titles'
// ink, the rest on the track; or one line filling, as pieces scanned or a wait counting, gliding from one place to the
// next. Its words stand over it, or beside it where the screen has its own, so a screen reader hears them once and not
// the line; a line whose words are nowhere on the screen says them itself (`said`).

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import { useDrawnValue } from "./useDrawnValue.ts";
import styles from "./progress.module.css";

export type StepState = "done" | "current" | "todo";

const SEGMENT = { done: undefined, current: styles.current, todo: styles.todo } as const;

/** A line, and its words over it where it has them. */
const Worded = ({
  words,
  className,
  children,
}: {
  words: string;
  className?: string | undefined;
  children: ReactNode;
}) => (
  <span className={classes(styles.worded, className)}>
    <span className={typeLook("secondary")}>{words}</span>
    {children}
  </span>
);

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
  const line = (
    <span className={classes(styles.steps, words === undefined && className)} aria-hidden="true">
      {steps.map((state, index) => (
        <span key={index} className={classes(styles.segment, SEGMENT[state])} data-state={state} />
      ))}
    </span>
  );
  return words === undefined ? line : <Worded {...{ words, className }}>{line}</Worded>;
}

/** Each step's state when the steps go in order and `current` (from 0) is the one under way; past the end, all done. */
export function stepStates(total: number, current: number): StepState[] {
  return Array.from({ length: total }, (_, index) => {
    if (index < current) return "done";
    return index === current ? "current" : "todo";
  });
}

/**
 * Steps named beneath their line, a client's way from lead to active: each step up to the one reached in the done
 * colour, that one named in the ink and heard as the current step, the rest to come.
 */
export function NamedSteps({
  names,
  reached,
  label,
  className,
}: {
  readonly names: readonly string[];
  /** The step reached, from 0. */
  readonly reached: number;
  /** What the steps are, as a screen reader names the list. */
  readonly label: string;
  readonly className?: string | undefined;
}) {
  const steps = names.map((_, index): StepState => (index <= reached ? "done" : "todo"));
  return (
    <div className={classes(styles.named, className)}>
      <StepProgress steps={steps} />
      {/* eslint-disable-next-line jsx-a11y-x/no-redundant-roles -- a list drawn without markers is no list to Safari's VoiceOver unless it says so */}
      <ol className={typeLook("caption", styles.names)} aria-label={label} role="list">
        {names.map((name, index) => (
          <li
            key={name}
            className={index === reached ? styles.reached : undefined}
            aria-current={index === reached ? "step" : undefined}
          >
            {name}
          </li>
        ))}
      </ol>
    </div>
  );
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
  const fill = useDrawnValue<HTMLSpanElement>("--local-at", `${String(at)}%`);
  const line = (
    <span
      className={classes(styles.track, words === undefined && className)}
      {...(said === undefined
        ? { "aria-hidden": true }
        : { role: "progressbar", "aria-label": said.label, "aria-valuenow": at, "aria-valuetext": said.text })}
    >
      <span ref={fill} className={classes(styles.fill, tone === "accent" && styles.accent)} />
    </span>
  );
  return words === undefined ? line : <Worded {...{ words, className }}>{line}</Worded>;
}
