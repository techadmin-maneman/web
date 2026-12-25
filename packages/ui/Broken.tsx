// What stands in a failed screen's place (./ErrorBoundary.tsx), one screen on every surface: what happened, said at
// once, and one or two ways on side by side, the main one at the right. The surface gives its words and its ways, and
// frames it as its other pages are.

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./broken.module.css";

export function Broken({
  title,
  level,
  main,
  other,
  className,
}: {
  readonly title: string;
  /** Its title as the page's heading, where nothing else on the page is one. */
  readonly level?: 1;
  /** The main way on: a button that loads the page again, or a link to reach us. */
  readonly main: ReactNode;
  readonly other?: ReactNode;
  readonly className?: string | undefined;
}) {
  const Title = level === undefined ? "p" : "h1";
  return (
    <div className={classes(styles.broken, className)}>
      <div role="alert">
        <Title className={typeLook("section", styles.title)}>{title}</Title>
      </div>
      <div className={styles.ways}>
        {other}
        {main}
      </div>
    </div>
  );
}
