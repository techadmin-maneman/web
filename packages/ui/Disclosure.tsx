// More, folded until asked for: a question and its answer, or a section's detail. The browser's own details and
// summary, so the keyboard, a screen reader and the browser's own find work as they expect. It is a box, its name beside
// a chevron that turns down as it opens, as a row that unfolds is (./ExpandRows.tsx). The site's look is underlined
// words; the ruled look draws a list's entries each a row with a plus that turns to a minus when open, and the site's
// Astro pages draw their own details element in it, with its classes. The link and icon looks are the site's header's:
// each opens what lies under the bar. The details element's own attributes, as the `name` that folds opening one at a
// time share, are handed to it.

import { GLYPHS, ICON_STROKES, ICONS } from "@maneman/brand/icons";
import type { AriaAttributes, DetailsHTMLAttributes, ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { iconButtonLook } from "./IconButton.tsx";
import { textLinkLook } from "./TextLink.tsx";
import { typeLook } from "./type.ts";
import styles from "./disclosure.module.css";

export function Disclosure({
  summary,
  children,
  open,
  look = "box",
  className,
  summaryClassName,
  label,
  current,
  ...rest
}: Omit<DetailsHTMLAttributes<HTMLDetailsElement>, "className"> & {
  readonly summary: ReactNode;
  readonly children?: ReactNode;
  readonly open?: boolean;
  /**
   * `site`: the site's underlined words, with no box. `ruled`: a row between hairlines, its summary beside a plus that
   * turns to a minus as it opens. `link` and `icon`: words, or an icon, in the site's header.
   */
  readonly look?: "box" | "site" | "ruled" | "link" | "icon";
  readonly className?: string | undefined;
  /** The summary's place, where the screen sets it apart: its own margin or type. */
  readonly summaryClassName?: string;
  /** What an icon alone is called. */
  readonly label?: string | undefined;
  /** Its words name the page shown, or a page over it. */
  readonly current?: AriaAttributes["aria-current"];
}) {
  if (look === "link" || look === "icon")
    return (
      <details {...rest} className={classes(styles.panel, className)} open={open}>
        <summary
          className={
            look === "link"
              ? textLinkLook({ quiet: true, className: styles.linkSummary })
              : iconButtonLook(styles.iconSummary)
          }
          aria-label={label}
          aria-current={current}
        >
          {summary}
        </summary>
        {children}
      </details>
    );
  if (look === "box")
    return (
      <details {...rest} className={classes(styles.fold, className)} open={open} data-roomed="alone">
        <summary className={classes(typeLook("body", styles.foldSummary), summaryClassName)}>
          <Icon className={styles.turns} d={GLYPHS.chevron} size="sm" />
          <span className={classes(styles.foldName, styles.foldText)}>{summary}</span>
        </summary>
        <div className={styles.beneath}>{children}</div>
      </details>
    );
  const ruled = look === "ruled";
  return (
    <details {...rest} className={classes(ruled ? styles.ruled : styles.disclosure, className)} open={open}>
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
