// The one before and the one after, either side of where the page stands among them: a week, or a call to review.

import { VERBS } from "@maneman/brand/action-icons";
import { IconButton } from "@maneman/ui/IconButton";
import { classes } from "@maneman/ui/classes";
import { typeLook } from "@maneman/ui/type";
import type { ReactNode } from "react";
import styles from "./calls-screen.module.css";

interface Way {
  readonly label: string;
  /** Null where there is none that way. */
  readonly go: (() => void) | null;
}

/** One that leads nowhere stays where the keyboard is, as the last press may have brought the page to its end. */
function Arrow(props: { readonly d: string; readonly way: Way; readonly settling: boolean }) {
  const { label, go } = props.way;
  return (
    <IconButton
      d={props.d}
      label={label}
      aria-disabled={go === null ? true : undefined}
      settling={props.settling && go !== null}
      onClick={go ?? undefined}
    />
  );
}

export function Either(props: {
  readonly before: Way;
  readonly after: Way;
  /** What the button beside them sent is on its way: they wait for it. */
  readonly settling?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const { settling = false } = props;
  return (
    <div className={classes(styles.stepper, props.className)}>
      <Arrow d={VERBS.previous} way={props.before} settling={settling} />
      {props.children}
      <Arrow d={VERBS.next} way={props.after} settling={settling} />
    </div>
  );
}

/** Where it stands among them, said as it changes. */
export const Place = ({ children }: { readonly children: string }) => (
  <span className={typeLook("secondary", styles.quiet)} aria-live="polite">
    {children}
  </span>
);
