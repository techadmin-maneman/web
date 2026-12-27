// The look of a filter's pill, one for every filter: a choice (./ToggleButton.tsx), a period (./DateRange.tsx) and a day
// (./DatePicker.tsx). One that can be taken away is a frame holding its words and its cross, each a button of its own.

import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./pill.module.css";

/** A pill that is one button; `on` fills it, where neither aria-pressed nor aria-checked says so. */
export const pillLook = (on: boolean, className?: string): string =>
  typeLook("secondary", classes(styles.pill, on && styles.on, className));

/** A choice's or a filter's: on navy, or with a second line, which makes it a box. */
export const togglePill = (look: { onInk: boolean; box: boolean; className?: string | undefined }): string =>
  pillLook(false, classes(look.onInk && styles.onInk, look.box && styles.box, look.className));
export const linesLook = styles.lines;
export const subLook = styles.sub;
export const countLook = styles.count;

/** The frame of a pill with a cross, and the two buttons in it. */
export const holdingLook = (on: boolean): string => pillLook(on, styles.holds);
export const insideLook = styles.inside;
export const crossLook = styles.cross;
export const crossMark = styles.mark;
