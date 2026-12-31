// A line saying a thing is done, after the mark that says so: signed, paid, agreed. What was declined, or is not agreed
// to yet, has no tick.

import { StepMark } from "@maneman/ui/StepMark";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./done-line.module.css";

export function DoneLine({ children }: { readonly children: string }) {
  return (
    <p className={typeLook("body", classes(strong, styles.line))}>
      <StepMark state="done" />
      <span>{children}</span>
    </p>
  );
}
