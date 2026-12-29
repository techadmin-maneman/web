// The row above a list that narrows it: a search, a few choices, and at its end how many match and the page's tools.
// Its boxes are the desk's height, labelled for a screen reader, and stand on one line where they fit.
//
//   <Toolbar label={copy.narrow} end={<span>{copy.count(12)}</span>}>
//     <SearchInput label={copy.search} value={find} onChange={setFind} />
//   </Toolbar>

import { VERBS } from "@maneman/brand/action-icons";
import type { ReactNode } from "react";
import { Button } from "./Button.tsx";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./toolbar.module.css";
import { tables } from "./words.ts";

export function Toolbar({
  label,
  end,
  onClear,
  className,
  waiting = false,
  children,
}: {
  /** What the row does, read to a screen reader: "Narrow the list". */
  readonly label: string;
  /** At the row's end: how many match, a download. */
  readonly end?: ReactNode;
  /** Takes off what the row narrows its list to, at its very end; given only while something is narrowed. */
  readonly onClear?: (() => void) | undefined;
  readonly className?: string | undefined;
  /** Drawn before what it narrows has come, and not yet usable. */
  readonly waiting?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.toolbar, className)} inert={waiting} role="search" aria-label={label}>
      {children}
      {(end !== undefined || onClear !== undefined) && (
        <div className={typeLook("secondary", styles.end)}>
          {end}
          {onClear !== undefined && (
            <Button
              variant="secondary"
              size="small"
              icon={VERBS.close}
              onClick={({ nativeEvent, currentTarget }) => {
                // The focus goes to the row's search, or its first box, not the page's top; a finger's press moves
                // nothing, as a phone's own keyboard would open.
                const row = currentTarget.closest("[role=search]");
                if ((nativeEvent as PointerEvent).pointerType !== "touch")
                  (
                    row?.querySelector<HTMLElement>("input[type=search]") ??
                    row?.querySelector<HTMLElement>("input, select, button[aria-expanded], button[aria-haspopup]")
                  )?.focus();
                onClear();
              }}
            >
              {tables.clear}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
