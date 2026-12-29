// A picture's room (./Photo.tsx), its corners and its ground, round a page's own `<picture>`: drawn whole with no script,
// so it never says that a picture did not come. It fills the box it is put in, whose shape is the page's.
//
//   <div class="photo"><PhotoFrame><picture>…</picture><PhotoLabel at="start">After</PhotoLabel></PhotoFrame></div>

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import styles from "./photo.module.css";

export function PhotoFrame({ children }: { readonly children: ReactNode }) {
  return <span className={classes(styles.room, styles.own, styles.card, styles.framed)}>{children}</span>;
}
