// One line across the window that stays while it is true: no signal, or a test console. An icon and the words at the
// middle, and one way on at its end where there is one. What was just done is a message instead (./say.ts), and what a
// page asks someone to read before acting a notice (./Notice.tsx).

import type { AriaRole, ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./banner.module.css";

export type BannerTone = "navy" | "amber" | "red";

export function Banner({
  tone,
  icon,
  action,
  role,
  className,
  children,
}: {
  readonly tone: BannerTone;
  readonly icon: string;
  /** One button or link. */
  readonly action?: ReactNode;
  /** `status` for a state that came by itself, `alert` for one to act on now; none for one a page opens with. */
  readonly role?: AriaRole;
  /** Its place, never its look. */
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={typeLook("caption", classes(styles.banner, styles[tone], className))} data-ground={GROUND[tone]}>
      <div className={styles.said} role={role}>
        <Icon className={styles.icon} d={icon} size="sm" />
        <span className={styles.words}>{children}</span>
      </div>
      {action !== undefined && <div className={styles.action}>{action}</div>}
    </div>
  );
}

const GROUND: Readonly<Record<BannerTone, "ink" | undefined>> = { navy: "ink", red: "ink", amber: undefined };
