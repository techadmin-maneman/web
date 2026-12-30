// One line across the window that stays while it is true: no signal, a technician's SOS. An icon and the words at the
// middle, and what it asks for at its end where there is anything: a phone keeps the words at the left, and two buttons
// go beneath them. What was just done is a message instead (./say.ts), and what a page asks someone to read before acting
// a notice (./Notice.tsx).

import type { AriaRole, ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./banner.module.css";

export type BannerTone = "navy" | "amber" | "red";

export function Banner({
  tone,
  icon,
  title,
  action,
  role,
  className,
  children,
}: {
  readonly tone: BannerTone;
  readonly icon: string;
  /** What it is, before the words that say more. */
  readonly title?: string;
  /** One button or link, or two: each takes the line's own white and its tone's colour. */
  readonly action?: ReactNode;
  /** `status` for a state that came by itself, `alert` for one to act on now; none for one a page opens with. */
  readonly role?: AriaRole;
  /** Its place, never its look. */
  readonly className?: string | undefined;
  readonly children?: ReactNode;
}) {
  return (
    <div className={typeLook("caption", classes(styles.banner, styles[tone], className))} data-ground={GROUND[tone]}>
      <div className={styles.said} role={role}>
        <Icon className={styles.icon} d={icon} size="sm" />
        <div className={styles.words}>
          {title !== undefined && <p className={strong}>{title}</p>}
          {children !== undefined && <p className={title === undefined ? styles.alone : undefined}>{children}</p>}
        </div>
      </div>
      {action !== undefined && <div className={styles.action}>{action}</div>}
    </div>
  );
}

const GROUND: Readonly<Record<BannerTone, "ink" | undefined>> = { navy: "ink", red: "ink", amber: undefined };
