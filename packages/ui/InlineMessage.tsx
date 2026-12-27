// A line beside its own field or row, saying what just happened there: an error, said at once; a change saved, said when
// the reader is next free; or a plain note. An icon tells the error from the change saved, so colour never says it
// alone. What a form or a page has to say is a Notice (./Notice.tsx), and what one press did a message (./say.ts).

import { GLYPHS, ICONS } from "@maneman/brand/icons";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./inline-message.module.css";

const ROLES = { error: "alert", saved: "status", note: undefined } as const;
const MARKS = { error: GLYPHS.wrong, saved: ICONS.tick, note: undefined } as const;

type Tone = "error" | "saved" | "note";

/**
 * The look alone, for a page that draws its own element, as the site's islands do; `ofRow` where it stands in place of
 * a row's own line, at that line's size, so the row keeps its height.
 */
export const messageLook = (look: {
  tone: Tone;
  ground?: "paper" | "ink";
  ofRow?: boolean;
  className?: string | undefined;
}) =>
  typeLook(
    "secondary",
    classes(
      styles.message,
      styles[look.tone],
      look.ground === "ink" ? styles.onInk : undefined,
      look.ofRow === true ? styles.ofRow : undefined,
      look.className,
    ),
  );

export function InlineMessage({
  tone,
  ground = "paper",
  className,
  id,
  inline = false,
  children,
}: {
  readonly tone: Tone;
  readonly ground?: "paper" | "ink";
  /** Where the screen sets it: its margins, never its colour or size. */
  readonly className?: string | undefined;
  /** For a box whose error it is, by aria-describedby, or to find it by. */
  readonly id?: string;
  /** Inside a row, beside its actions: a span, with no margin of its own. */
  readonly inline?: boolean;
  readonly children: ReactNode;
}) {
  const mark = MARKS[tone];
  const look = messageLook({ tone, ground, className: classes(styles.marked, inline && styles.inline, className) });
  const said = (
    <span className={styles.opening}>
      {mark !== undefined && (
        <span className={styles.icon}>
          <Icon d={mark} size="sm" />
        </span>
      )}
      <span className={styles.words}>{children}</span>
    </span>
  );
  const Line = inline ? "span" : "p";
  return (
    <Line className={look} role={ROLES[tone]} id={id}>
      {said}
    </Line>
  );
}
