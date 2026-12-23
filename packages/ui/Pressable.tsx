// Something drawn whole by its caller that is pressed whole: a step on a flow's canvas. It brings a button's keys and
// focus and no look of its own; an action with words is a Button or a TextButton.

import type { ButtonHTMLAttributes } from "react";
import { classes } from "./classes.ts";
import styles from "./pressable.module.css";

export function Pressable({ className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...rest} type={type} className={classes(styles.pressable, className)} />;
}
