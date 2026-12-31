// One thing said in a chat, among the others of its list: what they wrote at the left; what one of us wrote at the
// right, and what went by itself, tinted; and a note for the team across, in no bubble. Who said it and when stand
// beneath it, over a note, and why it did not go beneath that, with what may be done about it.
//
//   <Bubble kind="ours" when={copy.when(reply)} failed={copy.notSent} action={<Button>...</Button>}>{reply.text}</Bubble>
//
// The list gives the widest one may be, as `--bubble-measure`, so that the two sides read as two.

import type { ReactNode } from "react";
import styles from "./bubble.module.css";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";

interface BubbleProps {
  readonly kind: "theirs" | "ours" | "automatic" | "note";
  /** Who said it, and when. */
  readonly when: ReactNode;
  /** The words of the buttons an automatic message went with. */
  readonly buttons?: readonly string[];
  /** Why it did not go, or may not have. */
  readonly failed?: string | null;
  readonly action?: ReactNode;
  /** What was said, its own lines kept, or a picture; null where that was never kept. */
  readonly children: ReactNode;
}

const Buttons = ({ words }: { readonly words: readonly string[] }) => (
  <span className={typeLook("secondary", classes(strong, styles.buttons))}>
    {words.map((each) => (
      <span key={each}>{each}</span>
    ))}
  </span>
);

export function Bubble({ kind, when, buttons = [], failed = null, action, children }: BubbleProps) {
  const line = <span className={typeLook("secondary", styles.when)}>{when}</span>;
  if (kind === "note")
    return (
      <li className={typeLook("secondary", styles.note)}>
        {line}
        {children !== null && <span className={styles.words}>{children}</span>}
      </li>
    );
  return (
    <li className={classes(styles.said, kind === "theirs" ? styles.theirs : styles.ours)}>
      {children !== null && (
        <span className={classes(styles.words, styles.bubble, kind === "automatic" && styles.automatic)}>
          {children}
          {buttons.length > 0 && <Buttons words={buttons} />}
        </span>
      )}
      {line}
      {failed !== null && <span className={typeLook("secondary", styles.failed)}>{failed}</span>}
      {action}
    </li>
  );
}
