// A few short points in no order, each beside a small square: the client app's three points on each hair system.

import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./bullet-list.module.css";

export function BulletList({ points, className }: { points: readonly string[]; className?: string | undefined }) {
  return (
    <ul className={classes(typeLook("secondary", styles.points), className)}>
      {points.map((point) => (
        <li key={point} className={styles.point}>
          {point}
        </li>
      ))}
    </ul>
  );
}
