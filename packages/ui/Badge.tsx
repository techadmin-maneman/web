// A state beside what it is about, "Overdue", "Held", "Paid", in its tone: the one look every status takes. The tones
// are the status roles (packages/brand/tokens.css), so a badge follows its ground and the console's theme.
//
//   <Badge tone="error">{copy.overdue}</Badge>

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./badge.module.css";

/**
 * neutral: nothing to do; done: finished; attention: to look at; warning: waiting or running low; error: late, failed,
 * expired or run out.
 */
export type BadgeTone = "neutral" | "done" | "attention" | "warning" | "error";

export function Badge({
  tone = "neutral",
  small = false,
  className,
  children,
}: {
  readonly tone?: BadgeTone;
  /** The size it takes by itself in a table's cell, for a row as close as one. */
  readonly small?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <span
      className={classes(typeLook("caption", styles.badge), strong, small && styles.small, styles[tone], className)}
    >
      {children}
    </span>
  );
}

/** A state as words with no pill, for a phone's row: waiting is grey, good is navy, and what needs the person is red. */
export type WordsTone = "waiting" | "good" | "needs";

export function StateWords({ tone, children }: { readonly tone: WordsTone; readonly children: ReactNode }) {
  return <span className={typeLook("secondary", classes(strong, styles[tone]))}>{children}</span>;
}
