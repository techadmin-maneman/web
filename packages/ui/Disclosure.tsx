// More, folded until asked for: a question and its answer, or a section's detail. The browser's own details and
// summary, in the apps' look, so the keyboard and a screen reader work as they expect. The ruled look draws a list's
// entries each a row with a plus that turns to a minus when open; the site's Astro pages draw their own details element
// in it, with its classes. The panel look is the site's header's: a link or an icon that opens what lies under the bar.

import { GLYPHS, ICON_STROKES, ICONS } from "@maneman/brand/icons";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import styles from "./disclosure.module.css";

export function Disclosure({
  summary,
  children,
  open,
  look = "plain",
  className,
  summaryClassName,
}: {
  readonly summary: ReactNode;
  readonly children: ReactNode;
  readonly open?: boolean;
  /** `ruled`: a row between hairlines, its summary beside a plus that turns to a minus as it opens. */
  readonly look?: "plain" | "ruled";
  readonly className?: string | undefined;
  /** The summary's place, where the screen sets it apart: its own margin or type. */
  readonly summaryClassName?: string;
}) {
  const ruled = look === "ruled";
  return (
    <details className={classes(ruled ? styles.ruled : styles.disclosure, className)} open={open}>
      <summary className={classes(ruled ? styles.ruledSummary : styles.summary, summaryClassName)}>
        {ruled ? (
          <>
            <span>{summary}</span>
            <DisclosureSign />
          </>
        ) : (
          summary
        )}
      </summary>
      {children}
    </details>
  );
}

/** The ruled look's classes: the details element, its summary, the sign's drawing, and the plus's upright stroke. */
export const ruledDisclosureLook = {
  details: styles.ruled,
  summary: styles.ruledSummary,
  sign: styles.sign,
  upright: styles.upright,
} as const;

/** The panel look's class, for a details element whose summary has a link's look or an icon's, and no marker. */
export const panelDisclosureLook = (className?: string): string => classes(styles.panel, className);

/** The ruled look's sign: a plus whose upright stroke turns away as its details open, leaving a minus. */
export function DisclosureSign({ size = 17 }: { readonly size?: number }) {
  return (
    <svg
      className={styles.sign}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKES.sm}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={ICONS.minus} />
      <path className={styles.upright} d={GLYPHS.upright} />
    </svg>
  );
}
