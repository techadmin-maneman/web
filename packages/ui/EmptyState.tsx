// Nothing to show yet. On a page, the client app's design: one line in the serif and any more beneath it, a glyph above
// where Photos draws one, and a way on beneath. In a console panel, a table or a record's tab, the console redesign's
// one look (docs/decisions/0328-a-notice-in-its-own-wash.md): a glyph in a ring, a tick unless the caller names
// another, what there is none of, why beneath where it says, and the way to add the first beneath that, all at the
// middle. In a narrow card at a page's side, as the redesign's side cards say it: one muted line.

import type { ReactNode } from "react";
import { ICONS } from "@maneman/brand/icons";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./empty-state.module.css";

export function EmptyState(
  props:
    | {
        readonly look: "page";
        readonly lines: readonly [string, string?];
        /** Lines 12 px apart, as the documents set them; 16 otherwise. */
        readonly tight?: boolean;
        readonly icon?: string;
        readonly action?: ReactNode;
      }
    | { readonly look: "panel"; readonly line: ReactNode; readonly action?: ReactNode; readonly icon?: string }
    | {
        readonly look: "next";
        readonly line: string;
        readonly detail?: string | undefined;
        readonly action?: ReactNode;
        readonly icon?: string;
      }
    | { readonly look: "line"; readonly line: ReactNode },
) {
  if (props.look === "line") {
    return (
      <p className={typeLook("body", styles.quiet)} data-roomed="">
        {props.line}
      </p>
    );
  }
  if (props.look === "panel" || props.look === "next") {
    return (
      <div className={styles.empty} data-roomed="">
        <span className={styles.ring}>
          <Icon d={props.icon ?? ICONS.tick} size="sm" />
        </span>
        <p className={typeLook("body", classes(strong, styles.title))}>{props.line}</p>
        {props.look === "next" && props.detail !== undefined && (
          <p className={typeLook("secondary", styles.detail)}>{props.detail}</p>
        )}
        {props.action}
      </div>
    );
  }
  const [first, second] = props.lines;
  return (
    <div className={classes(styles.page, props.tight === true ? styles.tight : undefined)}>
      {props.icon !== undefined && <Icon className={styles.icon} d={props.icon} size="lg" />}
      <p className={styles.first}>{first}</p>
      {second !== undefined && <p className={typeLook("body", styles.line)}>{second}</p>}
      {props.action}
    </div>
  );
}
