// The row above a list that narrows it: a search, a few choices, and at its end how many match and the page's tools.
// Its boxes are the desk's height, labelled for a screen reader, and stand on one line where they fit.
//
//   <Toolbar label={copy.narrow} end={<span>{copy.count(12)}</span>}>
//     <SearchInput label={copy.search} value={find} onChange={setFind} />
//   </Toolbar>

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { TextButton } from "./TextLink.tsx";
import { typeLook } from "./type.ts";
import styles from "./toolbar.module.css";
import { tables } from "./words.ts";

export function Toolbar({
  label,
  end,
  className,
  children,
}: {
  /** What the row does, read to a screen reader: "Narrow the list". */
  readonly label: string;
  /** At the row's end: how many match, a way to clear, a download. */
  readonly end?: ReactNode;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.toolbar, className)} role="search" aria-label={label}>
      {children}
      {end !== undefined && <div className={typeLook("secondary", styles.end)}>{end}</div>}
    </div>
  );
}

/**
 * Takes off what the row narrows its list to, at the row's end, and goes with it. Pressed from the keyboard, it leaves
 * the focus on the row's first box, not at the page's top; a finger's press moves nothing, as a phone's own keyboard
 * would open.
 */
export function ClearButton({ onClear }: { readonly onClear: () => void }) {
  return (
    <TextButton
      tone="muted"
      compact
      icon={ACTION_ICONS.x}
      onClick={({ detail: presses, currentTarget }) => {
        if (presses === 0)
          currentTarget
            .closest("[role=search]")
            ?.querySelector<HTMLElement>("input, select, button[aria-expanded], button[aria-haspopup]")
            ?.focus();
        onClear();
      }}
    >
      {tables.clear}
    </TextButton>
  );
}
