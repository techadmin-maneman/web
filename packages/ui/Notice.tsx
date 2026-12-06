// A notice on a page or a panel (docs/decisions/0328-a-notice-in-its-own-wash.md): what to read before acting, in a wash
// of its own with an icon before the words, as a letterhead not set, a technician with no pay grade, or words not yet
// published. Information on its tint; something to put right on the warm wash; something wrong on the red. The words
// say it all; the icon is for the eye, so a screen reader hears the words alone.

import type { ReactNode } from "react";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { GLYPHS } from "@maneman/brand/icons";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import styles from "./notice.module.css";
import { useGlyph } from "./icon-actions.ts";

export type NoticeTone = "info" | "warning" | "bad";

/** A notice's two glyphs: the ringed i, and the warning triangle. */
type NoticeGlyph = "info" | "alert";

/** Each tone's glyph; a notice may draw the ringed i on a warm wash, where its words inform rather than warn. */
const GLYPH_OF: Readonly<Record<NoticeTone, NoticeGlyph>> = { info: "info", warning: "alert", bad: "alert" };

export function Notice({
  tone = "info",
  icon,
  className,
  children,
}: {
  readonly tone?: NoticeTone;
  readonly icon?: NoticeGlyph;
  readonly className?: string | undefined;
  /** Its words, and where it leads, as a link to set what it says is missing. */
  readonly children: ReactNode;
}) {
  const glyphs: Readonly<Record<NoticeGlyph, string>> = {
    info: useGlyph(GLYPHS.info, ACTION_ICONS.info),
    alert: useGlyph(GLYPHS.warning, ACTION_ICONS.triangleExclamationPoint),
  };
  return (
    <div className={classes(styles.notice, styles[tone], className)}>
      <Icon d={glyphs[icon ?? GLYPH_OF[tone]]} size="sm" />
      <div className={styles.words}>{children}</div>
    </div>
  );
}
