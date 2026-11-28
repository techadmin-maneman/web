// A notice on a page or a panel (docs/decisions/0328-a-notice-in-its-own-wash.md): what to read before acting, in a wash
// of its own with an icon before the words, as a letterhead not set, a technician with no pay grade, or words not yet
// published. Information on its tint; something to put right on the warm wash; something wrong on the red. The words
// say it all; the icon is for the eye, so a screen reader hears the words alone.

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import styles from "./notice.module.css";

export type NoticeTone = "info" | "warning" | "bad";

/** The redesign's own glyphs for a note: a ringed i, and a warning triangle. */
const GLYPHS = {
  info: "M3 12 A9 9 0 1 0 21 12 A9 9 0 1 0 3 12 M12 11 V17 M12 7.5 V7.51",
  alert: "M12 3 L2 20 H22 Z M12 10 V14 M12 17.5 V17.51",
} as const;

/** Each tone's glyph; a notice may draw the ringed i on a warm wash, where its words inform rather than warn. */
const ICON_OF: Readonly<Record<NoticeTone, string>> = { info: GLYPHS.info, warning: GLYPHS.alert, bad: GLYPHS.alert };

export function Notice({
  tone = "info",
  icon,
  className,
  children,
}: {
  readonly tone?: NoticeTone;
  readonly icon?: keyof typeof GLYPHS;
  readonly className?: string | undefined;
  /** Its words, and where it leads, as a link to set what it says is missing. */
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.notice, styles[tone], className)}>
      <Icon d={icon === undefined ? ICON_OF[tone] : GLYPHS[icon]} size="sm" />
      <div className={styles.words}>{children}</div>
    </div>
  );
}
