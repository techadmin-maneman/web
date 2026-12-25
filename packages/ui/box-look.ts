// What every box a person types in is drawn with (./Field.tsx, ./field.module.css): its look, its height and its width.

import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./field.module.css";

export const boxLook = typeLook("body", styles.box);

/**
 * How wide the console draws a box, by what it holds: a figure, an amount, a date, a line of words, or a choice as wide
 * as its longest. Without one, a box fills the room it is given.
 */
export type BoxWidth = "figure" | "amount" | "date" | "area" | "choice";

const WIDTHS: Record<BoxWidth, string | undefined> = {
  figure: styles.widthFigure,
  amount: styles.widthAmount,
  date: styles.widthDate,
  area: styles.widthArea,
  choice: styles.widthChoice,
};

/**
 * A box's height, which each app sets (--field-height, ./base.css): the tap's, or compact inside a table row, which
 * keeps the row at its height. On the ink, as the technician app's screens are, its edge and words are the ink's.
 */
export interface Sized {
  readonly compact?: boolean;
  readonly onInk?: boolean;
  readonly width?: BoxWidth | undefined;
}

/** The class of a width, for what holds a box and the mark at its end. */
export const widthOf = (width: BoxWidth | undefined) => width !== undefined && WIDTHS[width];

export const lineOf = ({ compact, onInk, width }: Sized) =>
  classes(compact === true ? styles.compact : styles.line, onInk === true && styles.onInk, widthOf(width));
