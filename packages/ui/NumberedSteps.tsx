// A short list, each line beside its mark: a number where the order matters, a dot or a tick where it does not. A line
// may have a title over its words and a picture beneath them. The room above it is its caller's.
//
//   <NumberedSteps steps={replacement.lines} />
//   <NumberedSteps mark="tick" items={[{ title: "Clean", text: "Wash with cold water.", picture: <Photo … /> }]} />

import { ICONS } from "@maneman/brand/icons";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./numbered-steps.module.css";
import tile from "./step-tile.module.css";

export interface StepItem {
  readonly title?: string;
  readonly text: string;
  readonly picture?: ReactNode;
}

type Lines =
  | { readonly steps: readonly string[]; readonly items?: never }
  | { readonly items: readonly StepItem[]; readonly steps?: never };

type NumberedStepsProps = Lines & {
  readonly mark?: "number" | "dot" | "tick";
  readonly className?: string | undefined;
};

export function NumberedSteps({ steps, items, mark = "number", className }: NumberedStepsProps) {
  const lines: readonly StepItem[] = items ?? steps.map((text) => ({ text }));
  const List = mark === "number" ? "ol" : "ul";
  return (
    // Named a list, as Safari's reader drops one drawn without its own marks.
    <List role="list" className={typeLook("secondary", classes(styles.steps, className))}>
      {lines.map(({ title, text, picture }, index) => (
        // Two lines may say the same, and none moves.
        <li key={index} className={classes(styles.step, title !== undefined && styles.titled)}>
          <span className={styles.mark} aria-hidden="true">
            {mark === "dot" ? (
              <span className={styles.dot} />
            ) : (
              <span className={typeLook("caption", classes(strong, styles.disc))}>
                {mark === "tick" ? <Icon d={ICONS.tick} size="xs" /> : index + 1}
              </span>
            )}
          </span>
          <div className={styles.words}>
            {title !== undefined && <p className={typeLook("body", styles.title)}>{title}</p>}
            <p className={styles.text}>{text}</p>
            {picture !== undefined && <div className={styles.picture}>{picture}</div>}
          </div>
        </li>
      ))}
    </List>
  );
}

/** One step of a few side by side, in a list its page draws: `number` as the page writes it, "01", and its picture. */
export function StepTile({
  number,
  title,
  text,
  note,
  children,
}: {
  readonly number?: string;
  readonly title: string;
  readonly text: string;
  /** A quieter line beneath the words. */
  readonly note: string;
  readonly children?: ReactNode;
}) {
  return (
    <li className={tile.tile}>
      <div className={classes(tile.words, number !== undefined && tile.numbered)}>
        {number !== undefined && (
          <span className={typeLook("card", tile.number)} aria-hidden="true">
            {number}
          </span>
        )}
        <h3 className={typeLook("card", tile.title)}>{title}</h3>
        <p className={typeLook("body", tile.text)}>{text}</p>
        <p className={typeLook("secondary", tile.note)}>{note}</p>
      </div>
      {children !== undefined && <div className={tile.picture}>{children}</div>}
    </li>
  );
}
