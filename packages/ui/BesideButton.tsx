// A button whose panel draws what it likes in the menu's frame, as a range's calendar does (./DateRange.tsx): over
// everything, beside the button, where a drawer's edge cannot cut it (./BesidePanel.tsx); in a sheet on a phone, and
// always with `sheet`. The panel may be a part fetched as it is opened: the button shows pressed meanwhile. A menu is a
// ./Popover.tsx.

import { Suspense, useRef, useState, type ButtonHTMLAttributes, type ReactNode, type RefObject } from "react";
import { classes } from "./classes.ts";
import { useIsPhone } from "./media.ts";
import { useDismissed } from "./useDismissed.ts";
import styles from "./beside-button.module.css";

interface BesideButtonProps {
  /** Its own look, with what a form's Field gives it. */
  readonly button: ButtonHTMLAttributes<HTMLButtonElement>;
  /** Its name, read out. */
  readonly label: string;
  readonly words: ReactNode;
  readonly className?: string | undefined;
  readonly sheet?: boolean;
  /** What it opens in a sheet. */
  readonly inSheet: (close: () => void) => ReactNode;
  /** What it opens beside itself. */
  readonly children: (close: () => void, button: RefObject<HTMLButtonElement | null>) => ReactNode;
}

function InSheet({ button, label, words, inSheet }: BesideButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        {...button}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(true);
        }}
      >
        {words}
      </button>
      {open && (
        <Suspense fallback={null}>
          {inSheet(() => {
            setOpen(false);
          })}
        </Suspense>
      )}
    </>
  );
}

function Beside({ button, label, words, className, children }: BesideButtonProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [root, close] = useDismissed(open, trigger, setOpen);
  return (
    <div className={classes(styles.root, className)} ref={root}>
      <button
        {...button}
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {words}
      </button>
      {open && <Suspense fallback={null}>{children(close, trigger)}</Suspense>}
    </div>
  );
}

export function BesideButton(props: BesideButtonProps) {
  const phone = useIsPhone();
  if (import.meta.env.MM_SHEETS === true) return <InSheet {...props} />;
  return phone || props.sheet === true ? <InSheet {...props} /> : <Beside {...props} />;
}
