// What a phone's row of a person ends with, when they are next seen or what waits for them: on two lines, the day over
// the time, rather than crowding their name.

import type { ReactNode } from "react";
import styles from "./row-end.module.css";

export const RowEnd = ({ children }: { readonly children: ReactNode }) => (
  <span className={styles.end}>
    <span>{children}</span>
  </span>
);
