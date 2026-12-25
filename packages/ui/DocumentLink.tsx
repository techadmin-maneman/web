// A document to open, as an invoice or a receipt: its name on a row of the paper's lighter shade, an arrow at the end.
// Pressing it asks for it, since it is made only then.

import type { ButtonHTMLAttributes } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./document-link.module.css";

export function DocumentButton({ className, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  return <button {...rest} type="button" className={classes(typeLook("body", styles.document), className)} />;
}
