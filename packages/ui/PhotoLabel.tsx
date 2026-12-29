// A word or a date over a picture: which side of a before and after it is, or when it was taken. "illustration" is the
// label of a picture made by AI, in the library's own word.

import { NOT_RECORDED } from "@maneman/web-kit/not-recorded";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import { ILLUSTRATION } from "./words.ts";
import styles from "./photo.module.css";

export function PhotoLabel({
  at,
  foot = false,
  children,
}: {
  readonly at: "start" | "end";
  /** At the picture's foot, rather than its top. */
  readonly foot?: boolean;
  readonly children: string;
}) {
  const place = classes(at === "start" ? styles.atStart : styles.atEnd, foot ? styles.atFoot : styles.atTop);
  return (
    <span className={typeLook("caption", classes(strong, styles.label, place, NOT_RECORDED))}>
      {children === "illustration" ? ILLUSTRATION : children}
    </span>
  );
}
