// A document to open, as an invoice or a receipt: its name on a row of the paper's lighter shade, its icon at the end.
// Pressing it asks for it, since it is made only then: the spinner stands in its icon's place meanwhile.

import type { ButtonHTMLAttributes, MouseEvent } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { Spinner } from "./Spinner.tsx";
import { typeLook } from "./type.ts";
import { useLate } from "./useLate.ts";
import styles from "./document-link.module.css";

export function DocumentButton({
  icon,
  busy = false,
  className,
  onClick,
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> & {
  /** What it is, from @maneman/brand/icons: a receipt. */
  readonly icon: string;
  /** Being fetched: said to a screen reader at once, and a second press does nothing. */
  readonly busy?: boolean;
}) {
  const late = useLate(busy);
  const press = (event: MouseEvent<HTMLButtonElement>) => {
    if (!busy) onClick?.(event);
  };
  return (
    <button
      {...rest}
      type="button"
      className={classes(typeLook("body", styles.document), className)}
      aria-busy={busy ? true : undefined}
      onClick={press}
    >
      {children}
      {late ? <Spinner size="sm" atOnce /> : <Icon className={styles.icon} d={icon} size="sm" />}
    </button>
  );
}
