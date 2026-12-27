// Nothing to show yet (docs/decisions/0464-one-message-one-question.md): one look on a tint, in two sizes. On a page, in
// a panel, a table or a record's tab: an icon where the caller names one, what there is none of, why beneath where it
// says, and the way to add the first beneath that, all at the middle. In a narrow card at a page's side: the line
// alone. The tick is only for a list that was worked through (`done`), never for one not started.

import type { ReactNode } from "react";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./empty-state.module.css";

interface Shown {
  readonly icon?: string;
  /** Every one was dealt with, as a queue that was cleared: a tick. */
  readonly done?: boolean;
  readonly action?: ReactNode;
}

type Full =
  | (Shown & { readonly look: "page"; readonly lines: readonly [string, string?] })
  | (Shown & { readonly look: "panel"; readonly line: ReactNode })
  | (Shown & { readonly look: "next"; readonly line: string; readonly detail?: string | undefined });

/** What there is none of, and why. */
function wordsOf(props: Full): readonly [line: ReactNode, detail?: string] {
  if (props.look === "page") return props.lines;
  return props.look === "next" ? [props.line, props.detail] : [props.line];
}

export function EmptyState(props: Full | { readonly look: "line"; readonly line: ReactNode }) {
  if (props.look === "line") {
    return (
      <div className={styles.place} data-roomed="">
        <p className={typeLook("secondary", classes(styles.tile, styles.small))}>{props.line}</p>
      </div>
    );
  }
  const [line, detail] = wordsOf(props);
  const icon = props.done === true ? ACTION_ICONS.circleCheck : props.icon;
  return (
    <div className={classes(styles.place, props.look === "page" && styles.onPage)} data-roomed="">
      <div className={styles.tile}>
        {icon !== undefined && <Icon className={styles.icon} d={icon} size="xl" />}
        <p className={typeLook("body", classes(strong, styles.line))}>{line}</p>
        {detail !== undefined && <p className={typeLook("secondary", styles.detail)}>{detail}</p>}
        {props.action !== undefined && props.action !== null && <div className={styles.action}>{props.action}</div>}
      </div>
    </div>
  );
}
