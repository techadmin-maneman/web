// A setting that is on or off, as a consent: a switch, said to a screen reader as one, named by the words beside it,
// and a press on those words turns it too. While the change is sent it stands where it was put, a spinner in its knob
// and a press doing nothing; one that did not go through goes back.

import { useEffect, useRef, useState } from "react";
import { classes } from "./classes.ts";
import { useWaits } from "./icon-actions.ts";
import { Spinner } from "./Spinner.tsx";
import styles from "./switch.module.css";

export function Switch({
  checked,
  onToggle,
  labelledBy,
  wholeRow = false,
  busy = false,
  disabled = false,
  className,
}: {
  readonly checked: boolean;
  readonly onToggle: () => void;
  /** The id of the words that name it. */
  readonly labelledBy: string;
  /** In a list's row: a press anywhere on the row turns it, not on its name alone. */
  readonly wholeRow?: boolean;
  /** Its change is on its way. */
  readonly busy?: boolean;
  readonly disabled?: boolean;
  readonly className?: string | undefined;
}) {
  const waits = useWaits({});
  const [put, setPut] = useState(checked);
  const on = busy ? put : checked;
  const toggle = () => {
    if (busy || disabled) return;
    setPut(!checked);
    onToggle();
  };
  // Its latest, for the words' own listener.
  const latest = useRef(toggle);
  useEffect(() => {
    latest.current = toggle;
  });
  useEffect(() => {
    const name = document.getElementById(labelledBy);
    const words = wholeRow ? (name?.closest("li") ?? name) : name;
    if (words === null) return undefined;
    const byWords = (event: MouseEvent) => {
      // Words chosen to be copied are no press, and two quick ones are one.
      const chosen = window.getSelection();
      if (event.detail > 1 || (chosen?.isCollapsed === false && chosen.getRangeAt(0).intersectsNode(words))) return;
      // A link among the words goes where it says.
      if (event.target instanceof Element && event.target.closest("a, button") === null) latest.current();
    };
    words.dataset.turns = "";
    words.addEventListener("click", byWords);
    return () => {
      delete words.dataset.turns;
      words.removeEventListener("click", byWords);
    };
  }, [labelledBy, wholeRow]);
  return (
    <button
      type="button"
      role="switch"
      className={classes(styles.switch, className)}
      aria-checked={on}
      aria-labelledby={labelledBy}
      aria-busy={busy ? true : undefined}
      disabled={disabled}
      aria-disabled={waits ? true : undefined}
      onClick={toggle}
    >
      <span className={styles.knob}>{busy && <Spinner size="sm" />}</span>
    </button>
  );
}
