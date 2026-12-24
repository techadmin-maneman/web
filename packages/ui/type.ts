// The eight text styles (./type.module.css): a screen asks for a style by what its words are for, "section" for a
// drawer's title, rather than for a size, so the hierarchy reads the same on every surface. A screen's own class adds
// its place, and a colour where its words are not the style's.

import { classes } from "./classes.ts";
import styles from "./type.module.css";

const STYLES = {
  display: styles.display,
  page: styles.page,
  section: styles.section,
  card: styles.card,
  body: styles.body,
  secondary: styles.secondary,
  caption: styles.caption,
  figure: styles.figure,
} as const;

export type TextStyle = keyof typeof STYLES;

/** Beside a style: the weight of a field's label, a small heading in a card or a button's words. */
export const strong = styles.strong;

export const typeLook = (style: TextStyle, className?: string): string => classes(STYLES[style], className);
