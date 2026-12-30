// What a visit's ending still needs, marked in red where a press found it missing (@maneman/ui/useMissing): a reason, one
// of a few pills, or a thing to do, a row with its mark and the way to do it.

import { classes } from "@maneman/ui/classes";
import { StepMark } from "@maneman/ui/StepMark";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { strong, typeLook } from "@maneman/ui/type";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import type { ReactNode } from "react";
import styles from "./frame.module.css";

export function Reasons(props: {
  /** What the choice is, read out, and said again as it is found missing. */
  readonly why: string;
  readonly isMissed: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div data-missing={props.isMissed ? "" : undefined}>
      <ToggleGroup className={styles.reasons} label={props.why}>
        {props.children}
      </ToggleGroup>
      {props.isMissed && (
        <VisuallyHidden>
          <span role="alert">{props.why}</span>
        </VisuallyHidden>
      )}
    </div>
  );
}

export function Needed(props: {
  readonly done: boolean;
  readonly isMissed?: boolean;
  readonly title: string;
  readonly state: string;
  readonly action?: ReactNode;
}) {
  const isMissed = props.isMissed === true && !props.done;
  const todo = isMissed ? "fix" : "todo";
  return (
    <li className={styles.needed} data-missing={isMissed ? "" : undefined}>
      <StepMark state={props.done ? "done" : todo} />
      <span className={styles.neededWords}>
        <span className={classes(typeLook("secondary", strong), styles.neededName)}>{props.title}</span>
        <span
          key={String(isMissed)}
          className={classes(typeLook("secondary"), styles.neededState)}
          role={isMissed ? "alert" : undefined}
        >
          {props.state}
        </span>
      </span>
      {props.action}
    </li>
  );
}
