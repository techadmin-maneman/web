// A guided task's words (../visit/tasks.ts): the numbered instructions and what to watch for. The checklist step shows
// them above its Done (./Checklist.tsx), and Guides alone, read-only (../guides/). No reference photograph is drawn
// until the training lead gives one (docs/decisions/0296-no-empty-reference-photograph.md).

import { NumberedSteps } from "@maneman/ui/NumberedSteps";
import { Card } from "@maneman/ui/Card";
import { visit } from "../content.ts";
import type { TaskWords } from "../visit/index.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./steps.module.css";

export function TaskGuide({ words, inCards = false }: { readonly words: TaskWords; readonly inCards?: boolean }) {
  const Part = inCards ? Card : "div";
  return (
    <>
      {words.how.length > 0 && (
        <Part {...(inCards ? {} : { className: styles.how })}>
          <NumberedSteps ruled steps={words.how} />
        </Part>
      )}
      {words.watch !== null && (
        <Part {...(inCards ? {} : { className: styles.watch })}>
          <p className={typeLook("secondary", classes(strong, styles.watchTitle))}>{visit.watchFor}</p>
          <p className={typeLook("secondary", styles.watchLine)}>{words.watch}</p>
        </Part>
      )}
    </>
  );
}
