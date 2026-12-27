// A notice on a page or a panel (docs/decisions/0464-one-message-one-question.md): what to read before acting, in a wash
// of its own with an icon before the words, as a letterhead not set, a technician with no pay grade, or a refusal above
// a form's buttons. A title where there is one, its line beneath, and one act where there is one to take; or, where a tap
// opens what it is about, the whole notice is that button. The words say it all; the icon is for the eye, so a screen
// reader hears the words alone.

import type { ReactNode } from "react";
import { GLYPHS } from "@maneman/brand/icons";
import { Button } from "./Button.tsx";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./notice.module.css";

export type NoticeTone = "info" | "warning" | "bad";

/** A notice's two glyphs a caller may name: the ringed i, and the warning triangle. */
const NOTICE_GLYPHS = { info: GLYPHS.info, alert: GLYPHS.warning } as const;
type NoticeGlyph = keyof typeof NOTICE_GLYPHS;

/** Each tone's own glyph; a notice may draw the ringed i on a warm wash, where its words inform rather than warn. */
const GLYPH_OF: Readonly<Record<NoticeTone, string>> = {
  info: GLYPHS.info,
  warning: GLYPHS.warning,
  bad: GLYPHS.wrong,
};

const HEADINGS = { 2: "h2", 3: "h3" } as const;

export interface NoticeProps {
  readonly tone?: NoticeTone;
  readonly icon?: NoticeGlyph;
  readonly title?: ReactNode;
  /** Its title as a heading in the screen's outline, where a reader jumps to it: a client's alerts before a visit. */
  readonly level?: 2 | 3;
  /** The one act it asks for. */
  readonly action?: { readonly label: string; readonly onPress: () => void; readonly busy?: boolean };
  /** Opens what it is about, as a job that could not send. The whole notice is then a button, with no act of its own. */
  readonly onOpen?: () => void;
  /**
   * Said the moment it appears, as a refusal is; not for one a screen opens with. One a tap opens is a button, which is
   * never said as an alert, so `live` counts only without `onOpen`.
   */
  readonly live?: boolean;
  readonly className?: string | undefined;
  /** To find it by, or for a box whose error it is. */
  readonly id?: string;
  /** Its words, and where it leads, as a link to set what it says is missing. */
  readonly children?: ReactNode;
}

export function Notice({
  tone = "info",
  icon,
  title,
  level,
  action,
  onOpen,
  live = false,
  className,
  id,
  children,
}: NoticeProps) {
  const look = classes(typeLook("secondary", styles.notice), styles[tone], className);
  const mark = (
    <span className={styles.icon}>
      <Icon d={icon === undefined ? GLYPH_OF[tone] : NOTICE_GLYPHS[icon]} size="sm" />
    </span>
  );
  const hasLine = children !== undefined && children !== null;
  if (onOpen !== undefined) {
    // Inside a button every part is a span.
    return (
      <button type="button" className={classes(look, styles.opens)} id={id} onClick={onOpen}>
        {mark}
        <span className={styles.words}>
          {title !== undefined && <span className={classes(strong, styles.title)}>{title}</span>}
          {hasLine && <span className={classes(styles.line, title !== undefined && styles.under)}>{children}</span>}
        </span>
        <span className={styles.chevron}>
          <Icon d={GLYPHS.chevron} size="sm" />
        </span>
      </button>
    );
  }
  const Title = level === undefined ? "div" : HEADINGS[level];
  return (
    <div className={look} id={id}>
      {mark}
      <div className={styles.words}>
        {/* What is said at once is the words alone, never the act beneath them. */}
        <div role={live ? "alert" : undefined}>
          {title !== undefined && (
            <Title className={typeLook("secondary", classes(strong, styles.title))}>{title}</Title>
          )}
          {hasLine && <div className={classes(styles.line, title !== undefined && styles.under)}>{children}</div>}
        </div>
        {action !== undefined && (
          <Button
            variant="secondary"
            size="small"
            words
            className={styles.act}
            busy={action.busy}
            onClick={action.onPress}
          >
            {action.label}
          </Button>
        )}
      </div>
    </div>
  );
}
