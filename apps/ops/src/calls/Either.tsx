// The one before and the one after, either side of where the page stands among them: a week, or a call to review.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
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

function Arrow({ d, way: { label, go } }: { readonly d: string; readonly way: Way }) {
  return <IconButton d={d} size="md" label={label} disabled={go === null} onClick={go ?? undefined} />;
}

export function Either(props: {
  readonly before: Way;
  readonly after: Way;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.stepper, props.className)}>
      <Arrow d={ACTION_ICONS.chevronLeft} way={props.before} />
      {props.children}
      <Arrow d={ACTION_ICONS.chevronRight} way={props.after} />
    </div>
  );
}

/** Where it stands among them, said as it changes. */
export const Place = ({ children }: { readonly children: string }) => (
  <span className={typeLook("secondary", styles.quiet)} aria-live="polite">
    {children}
  </span>
);
