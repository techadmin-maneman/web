// Where one thing of a list stands: done, a navy disc, its tick drawn in as it is done; under way, a navy ring round a
// dot; to do, a grey ring, round its number where the list counts its steps; to fix, a red ring with its mark. The words
// beside it say which, so the mark itself is not read out.

import { useState } from "react";
import { ICONS } from "@maneman/brand/icons";
import { Icon } from "./Icon.tsx";
import { strong, typeLook } from "./type.ts";
import { classes } from "./classes.ts";
import styles from "./step-mark.module.css";

export type MarkState = "done" | "now" | "todo" | "fix";

export function StepMark({ state, n }: { readonly state: MarkState; readonly n?: number }) {
  // Whether it has been anything but done since it was drawn: a list opened with it done shows its tick whole.
  const [undone, setUndone] = useState(state !== "done");
  if (state !== "done" && !undone) setUndone(true);
  return (
    <span className={typeLook("caption", classes(strong, styles.mark, styles[state]))} aria-hidden="true">
      {state === "done" && (
        <span className={undone ? styles.drawnIn : styles.tick}>
          <Icon d={ICONS.tick} size="xs" />
        </span>
      )}
      {state === "now" && <span className={styles.dot} />}
      {state === "todo" && n}
      {state === "fix" && "!"}
    </span>
  );
}
