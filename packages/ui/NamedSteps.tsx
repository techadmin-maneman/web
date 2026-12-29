// How far along something is, its steps named: a client's way from lead to active, on the console. Apart from
// ./Progress.tsx, so a phone that never shows it does not keep it.

import { classes } from "./classes.ts";
import { StepProgress, type StepState } from "./Progress.tsx";
import { typeLook } from "./type.ts";
import styles from "./named-steps.module.css";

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
