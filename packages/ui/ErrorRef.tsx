// What a person quotes when they say a screen failed: the start of the API's ID for the call, which every line the
// API logged of that call carries, and a button that copies the whole ID.

import { classes } from "./classes.ts";
import { CopyButton, type CopyWords } from "./CopyButton.tsx";
import { typeLook } from "./type.ts";
import styles from "./error-ref.module.css";

/** As many characters as a person reads out or types without a slip, and enough to find the one call. */
const SHOWN = 8;

export interface ErrorRefWords extends CopyWords {
  /** Before the reference, as "Ref". */
  readonly label: string;
}

export function ErrorRef({
  requestId,
  words,
  className,
}: {
  requestId: string;
  words: ErrorRefWords;
  className?: string;
}) {
  return (
    <p className={classes(typeLook("caption", styles.ref), className)}>
      <span>{words.label} </span>
      <CopyButton text={requestId} words={words}>
        <span className={styles.id}>{requestId.slice(0, SHOWN)}</span>
      </CopyButton>
    </p>
  );
}
