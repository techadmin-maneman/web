// A dot in a state's colour, or a visit's kind, always beside the word it stands for, which is what is read out.
//
//   <Dot tone="error" /> {copy.unread}

import type { BadgeTone } from "./Badge.tsx";
import { classes } from "./classes.ts";
import styles from "./dot.module.css";

export type DotKind = "fit" | "service" | "consultation";

export function Dot(props: { readonly tone: BadgeTone } | { readonly kind: DotKind }) {
  return <span className={classes(styles.dot, styles["tone" in props ? props.tone : props.kind])} aria-hidden="true" />;
}
