// A table row's first cell, which names the row: a screen reader says it before each of the row's other cells. A
// line beneath the name, as a client's mobile, where it has one, and a mark before both, as their initials.

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import form from "./forms.module.css";

export function RowHead({
  meta,
  mark,
  wraps = false,
  children,
}: {
  readonly meta?: ReactNode;
  readonly mark?: ReactNode;
  /** A name of typed words, as a society's, which runs to a second line where its table has no room. */
  readonly wraps?: boolean;
  readonly children: ReactNode;
}) {
  const named = (
    <>
      {children}
      {meta !== undefined && <span className={typeLook("secondary", form.rowHeadMeta)}>{meta}</span>}
    </>
  );
  return (
    <th scope="row" className={classes(form.rowHead, wraps && form.rowHeadWraps)}>
      {mark === undefined ? (
        named
      ) : (
        <span className={form.rowHeadMarked}>
          {mark}
          <span>{named}</span>
        </span>
      )}
    </th>
  );
}
