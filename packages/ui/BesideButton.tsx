// A button whose panel draws its own frame, as a range's calendar does (./DateRange.tsx): over everything, beside the
// button, where a drawer's edge cannot cut it (./useBeside.ts). A menu is a ./Popover.tsx.

import { useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type RefObject } from "react";
import { useDismissed } from "./useDismissed.ts";
import { classes } from "./classes.ts";
import styles from "./beside-button.module.css";

export function BesideButton(props: {
  /** Its own look, with what a form's Field gives it. */
  readonly button: ButtonHTMLAttributes<HTMLButtonElement>;
  /** Its name, read out. */
  readonly label: string;
  readonly words: ReactNode;
  readonly className?: string | undefined;
  readonly children: (close: () => void, button: RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [root, close] = useDismissed(open, trigger, setOpen);
  return (
    <div className={classes(styles.root, props.className)} ref={root}>
      <button
        {...props.button}
        ref={trigger}
        type="button"
        aria-label={props.label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {props.words}
      </button>
      {open && (
        <div id={id} className={styles.panel} data-ground="card">
          {props.children(close, trigger)}
        </div>
      )}
    </div>
  );
}
