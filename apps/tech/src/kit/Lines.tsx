import { classes } from "@maneman/ui/classes";
import { strong, typeLook } from "@maneman/ui/type";
import { dotsKept } from "@maneman/web-kit/kept-whole";
import styles from "./kit.module.css";

/** What stands under a row's name, a line each; one too long for its phone starts no line on a dot. */
export const Lines = ({ of }: { readonly of: readonly string[] }) =>
  of.map((line) => (
    <span key={line} className={styles.metaLine}>
      {dotsKept(line)}
    </span>
  ));

/** The word at a row's end: how the thing stands, or a tool's label. */
export const EndWord = ({ isBad = false, children }: { readonly isBad?: boolean; readonly children: string }) => (
  <span className={typeLook("secondary", classes(strong, isBad && styles.out))}>{children}</span>
);
