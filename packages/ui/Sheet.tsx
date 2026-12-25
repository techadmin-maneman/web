// A sheet that rises from the foot of the column (docs/prompts/phase2-frontend.md,
// "Motion"): a booking's steps, a photograph to download, a question before a
// tap that cannot be taken back. It is a native modal <dialog> the width of the
// column and the height of the screen, clear but for what the caller draws at
// its foot, over the ink the boards draw behind a sheet.
//
// It opens as it is drawn and closes as it leaves the page (./useModal.ts). A
// caller that closes it itself -- Close, Done -- keeps a ref to it. While it is
// open it has its own entry in the history, so a phone's Back or the browser's
// closes it rather than leaving the page (./sheetHistory.ts). One whose answer is on its way is `held`: no way out of
// it works until that is done, as none out of a drawer's does (./Dialog.tsx).

import { useContext, useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { classes } from "./classes.ts";
import { Held } from "./hold-open.ts";
import { enterSheet } from "./sheetHistory.ts";
import { topmost, useModal } from "./useModal.ts";
import { typeLook } from "./type.ts";
import styles from "./sheet.module.css";

/** Back closes the sheet, or answers it where Back is an answer, as Escape does. */
function useBackCloses(
  dialog: RefObject<HTMLDialogElement | null>,
  onCancel: (() => void) | undefined,
  held: boolean,
): void {
  const cancel = useRef(onCancel);
  const isHeld = useRef(held);
  useLayoutEffect(() => {
    cancel.current = onCancel;
    isHeld.current = held;
  });
  useLayoutEffect(
    () =>
      enterSheet(
        () => {
          if (cancel.current === undefined) dialog.current?.close();
          else cancel.current();
        },
        () => isHeld.current,
      ),
    [dialog],
  );
}

/**
 * While the sheet is held its Escape is kept from the browser, which would close it on a second one whatever was said.
 * A dialog opened over it keeps its own.
 */
function useEscapeWaits(dialog: RefObject<HTMLDialogElement | null>, held: boolean): void {
  useEffect(() => {
    if (!held) return undefined;
    const stop = (event: KeyboardEvent) => {
      if (event.key === "Escape" && topmost() === dialog.current) event.preventDefault();
    };
    document.addEventListener("keydown", stop);
    return () => {
      document.removeEventListener("keydown", stop);
    };
  }, [dialog, held]);
}

/**
 * The sheet itself, on paper, as the client app's boards draw it: it scrolls when it is taller than the screen, and
 * keeps clear of the phone's home bar. A sheet's own class sets what its steps hold.
 */
export function SheetPanel({
  className,
  children,
}: {
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.panel, className)} data-ground="card">
      {children}
    </div>
  );
}

/**
 * The way out of a sheet, in words above its panel: in the paper's own colour on the dark ground around a sheet, or
 * quieter on a screen of ink.
 */
export function SheetClose({
  onClose,
  quiet = false,
  children,
}: {
  readonly onClose: () => void;
  readonly quiet?: boolean;
  readonly children: ReactNode;
}) {
  const held = useContext(Held);
  return (
    <button
      type="button"
      className={classes(typeLook("secondary", styles.close), quiet && styles.closeQuiet)}
      disabled={held}
      onClick={onClose}
    >
      {children}
    </button>
  );
}

export function Sheet({
  ref,
  labelledBy,
  className,
  busy = false,
  held = false,
  rises = true,
  outsideTapCloses = true,
  onClose,
  onCancel,
  children,
}: {
  /** The caller's own ref, to close the sheet from inside it. */
  readonly ref?: RefObject<HTMLDialogElement | null>;
  /** The id of the sheet's heading, which names it. */
  readonly labelledBy: string;
  /** The caller's own class for the frame: the focus ring's colour over the dark ground, say. */
  readonly className?: string | undefined;
  /** Working on what was asked, as a card being made: said to a screen reader. */
  readonly busy?: boolean;
  /** Its answer on its way: it stays until that is done, so what comes of it is seen. */
  readonly held?: boolean;
  /** False for a sheet that is simply there, as the technician app's questions are: its board draws no motion. */
  readonly rises?: boolean;
  /** False where a tap on the ground around the sheet should do nothing, as on a question that wants an answer. */
  readonly outsideTapCloses?: boolean;
  /** The sheet has closed: by the caller, by Escape or a phone's Back, or by a tap around it. Not as it leaves the page. */
  readonly onClose?: () => void;
  /** Escape or a phone's Back, where they are an answer rather than a close: "No" on a question. */
  readonly onCancel?: () => void;
  readonly children: ReactNode;
}) {
  const own = useRef<HTMLDialogElement>(null);
  const dialog = ref ?? own;
  const leaving = useModal(dialog);
  useBackCloses(dialog, onCancel, held);
  useEscapeWaits(dialog, held);

  return (
    // Its click is a tap on the ground around the sheet; the keyboard's way out is Escape, which the dialog answers.
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      className={classes(styles.frame, rises && styles.rises, className)}
      aria-labelledby={labelledBy}
      aria-busy={busy ? true : undefined}
      onCancel={
        onCancel === undefined && !held
          ? undefined
          : (event) => {
              event.preventDefault();
              if (!held) onCancel?.();
            }
      }
      onClose={(event) => {
        // A close that arrives once the sheet is open again is stale: the caller stepped out of the way and back.
        if (leaving.current || event.currentTarget.open) return;
        // Closed by the browser itself all the same, as a phone's Back can.
        if (held) event.currentTarget.showModal();
        else onClose?.();
      }}
      onClick={(event) => {
        if (outsideTapCloses && !held && event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <Held value={held}>{children}</Held>
    </dialog>
  );
}
