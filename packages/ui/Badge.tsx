// A state beside what it is about, "Overdue", "Held", "Paid", in its tone: the one look every status takes. The tones
// are the status roles (packages/brand/tokens.css), so a badge follows its ground and the console's theme.
//
//   <Badge tone="error">{copy.overdue}</Badge>

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./badge.module.css";

/**
 * neutral: nothing to do; done: finished; attention: to look at; warning: waiting or running low; error: late, failed,
 * expired or run out.
 */
export type BadgeTone = "neutral" | "done" | "attention" | "warning" | "error";

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  readonly tone?: BadgeTone;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return <span className={classes(typeLook("caption", styles.badge), styles[tone], className)}>{children}</span>;
}
