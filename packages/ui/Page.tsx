// A screen's column: its room at the sides and between its blocks, the same on every screen of an app.
//
//   <Page width="app" ground="card">{blocks}</Page>

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import styles from "./page.module.css";

export type PageWidth = "app" | "wide" | "full";

export function Page({
  width = "wide",
  ground = "page",
  children,
}: {
  /** A phone's column, centred past it; as wide as the app lets a page be; or all there is. */
  readonly width?: PageWidth;
  /** The page's grey, or white. */
  readonly ground?: "page" | "card";
  readonly children: ReactNode;
}) {
  return (
    <div
      className={classes(styles.page, styles[width], ground === "card" && styles.white)}
      data-ground={ground === "card" ? "card" : undefined}
    >
      {children}
    </div>
  );
}
