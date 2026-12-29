// The camera's own screen, on the night's ink: the whole screen on a phone, a frame of the phone apps' column over the
// page on a wider one. A head with the cross at its left and room for a torch at its right, the view with one line over
// it, and what is pressed beneath. It rises and leaves as a sheet does (./panel-head.module.css), and a phone's Back
// and Escape close it, as they close a sheet (./sheetHistory.ts). What fills it is ./PhotoCapture.tsx.

import { ICONS } from "@maneman/brand/icons";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./camera-frame.module.css";
import { classes } from "./classes.ts";
import { IconButton } from "./IconButton.tsx";
import { enterSheet } from "./sheetHistory.ts";
import { strong, typeLook } from "./type.ts";
import { useModal } from "./useModal.ts";

/** The dialog, one for as long as the camera is open, whatever it holds. */
export function CameraFrame({
  label,
  part,
  className,
  onClose,
  children,
}: {
  /** The dialog's name, read as it opens. */
  readonly label: string;
  /** What it holds now: as it changes, what had the keyboard has gone, so the frame takes it. */
  readonly part: string;
  readonly className?: string | undefined;
  readonly onClose: () => void;
  /** A CameraScreen. */
  readonly children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const leaving = useModal(dialog);
  const closing = useRef(onClose);
  useLayoutEffect(() => {
    closing.current = onClose;
  });
  useLayoutEffect(
    () =>
      enterSheet(() => {
        closing.current();
      }),
    [],
  );
  useLayoutEffect(() => {
    dialog.current?.focus();
  }, [part]);

  return (
    <dialog
      ref={dialog}
      className={classes(styles.frame, className)}
      aria-label={label}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={(event) => {
        const closed = event.currentTarget;
        if (!leaving.current && closed.isConnected && !closed.open) closed.showModal();
      }}
    >
      {children}
    </dialog>
  );
}

/** What the frame holds: its head, the view with a line over it, and its foot. */
export function CameraScreen(props: {
  readonly closeLabel: string;
  readonly onClose: () => void;
  /** In the middle of the head, where the caller names what is taken on the screen too. */
  readonly title?: ReactNode;
  /** At the head's right: a torch, where the phone has one. */
  readonly end?: ReactNode;
  /** Over the view: what to frame, or what to look for in the photograph. */
  readonly prompt?: string | null | undefined;
  /** The line over the view came for a reason, and is read out. */
  readonly told?: boolean;
  readonly foot: ReactNode;
  /** The view. */
  readonly children: ReactNode;
}) {
  const { prompt = null } = props;
  return (
    <>
      <div className={styles.head}>
        <IconButton d={ICONS.cross} label={props.closeLabel} className={styles.close} onClick={props.onClose} />
        <div className={styles.title}>{props.title}</div>
        <div className={styles.end}>{props.end}</div>
      </div>
      <div className={styles.view}>
        {props.children}
        {prompt !== null && (
          <p
            className={typeLook("secondary", classes(strong, styles.prompt))}
            role={props.told === true ? "status" : undefined}
          >
            {prompt}
          </p>
        )}
      </div>
      {props.foot}
    </>
  );
}
