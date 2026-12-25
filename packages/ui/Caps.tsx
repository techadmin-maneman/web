import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./caps.module.css";

/** The label's look, for an element Caps does not draw: a legend, a link, a button. */
export const capsLook = (className?: string): string => typeLook("caption", className);

/**
 * A badge's look: a state, "Prepaid" or "At visit", beside what it is about. Amber on a card, muted on ink, or white on
 * ink for the job in hand. The caller's class sets its place alone.
 */
export const badgeLook = (tone: "brass" | "muted" | "onInk", className?: string): string =>
  typeLook("caption", classes(styles.badge, styles[tone], className));

/** A label in the caption style: it names a group or a state, "Your next visit", "Leave". Its place is the caller's class. */
export function Caps({
  as: Tag = "span",
  id,
  className,
  children,
}: {
  as?: "span" | "p" | "h2" | "h3" | "dt" | "th";
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag className={capsLook(className)} id={id}>
      {children}
    </Tag>
  );
}
