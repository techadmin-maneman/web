// A page's data on its way, and a page whose data did not come. The client app's
// design draws both; the others follow its shapes. Each app gives them
// its words, its ground and its own class for the spacing its design draws.

import { useActionIcon } from "./icon-actions.ts";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import type { ReactNode } from "react";
import { Button, type ButtonVariant } from "./Button.tsx";
import { classes } from "./classes.ts";
import { ErrorRef } from "./ErrorRef.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { states } from "./words.ts";
import { typeLook } from "./type.ts";
import styles from "./states.module.css";

/** The shape of a label and a card while the data comes, and the word for it, said once. */
export function Loading({
  label = states.loading,
  ground = "paper",
  className,
}: {
  /** The word said for it, the shared one unless the app says another. */
  label?: string;
  ground?: "paper" | "ink";
  className?: string;
}) {
  const shade = ground === "ink" ? styles.onInk : styles.onPaper;
  return (
    <div className={classes(styles.loading, className)} role="status" data-roomed="">
      <VisuallyHidden>{label}</VisuallyHidden>
      <div className={classes(styles.line, shade)} />
      <div className={classes(styles.card, shade)} />
    </div>
  );
}

/** Failed's box and its line, for a page whose way on is not a retry (the client app's NotFound). */
export const failedLook = styles.failed;
export const failedLineLook = styles.message;

/**
 * Tries again. Where the line and its button give way to what comes, the focus goes to the page or the drawer they stood
 * in, not to the top of the document.
 */
function retryFrom(button: HTMLElement, onRetry: () => void): void {
  const within = button.closest<HTMLElement>('[tabindex="-1"]');
  onRetry();
  requestAnimationFrame(() => {
    if (!button.isConnected && document.activeElement === document.body) within?.focus({ preventScroll: true });
  });
}

/** One line saying the data did not come, said at once, and a way to try again. */
export function Failed({
  message,
  retry,
  onRetry,
  button = "outline",
  polite = false,
  className,
  messageClassName,
  retryClassName,
  reference = null,
  also = null,
}: {
  message: string;
  retry: string;
  onRetry: () => void;
  /** The retry's look: outlined by default, on the ground the app draws. */
  button?: ButtonVariant;
  /** Said when the reader is next free rather than at once: a page waiting for the connection, which is no fault. */
  polite?: boolean;
  className?: string;
  messageClassName?: string;
  retryClassName?: string;
  /** The failed call's reference (./ErrorRef.tsx), under the line. */
  reference?: ReactNode;
  /** A second way on, beside the retry: a link to reach us. */
  also?: ReactNode;
}) {
  const retryIcon = useActionIcon(ACTION_ICONS.refreshCw);
  const retryButton = (
    <Button
      variant={button}
      size="small"
      className={retryClassName}
      icon={retryIcon}
      onClick={(event) => {
        retryFrom(event.currentTarget, onRetry);
      }}
    >
      {retry}
    </Button>
  );
  return (
    <div
      className={classes(styles.failed, className)}
      role={polite ? "status" : "alert"}
      data-roomed=""
      data-tips-beneath=""
    >
      <p className={classes(styles.message, messageClassName)}>{message}</p>
      {reference}
      {also === null ? (
        retryButton
      ) : (
        <div className={styles.ways}>
          {retryButton}
          {also}
        </div>
      )}
    </div>
  );
}

/** A console panel while its data comes, at the panel's padding. */
export function PanelLoading() {
  return <Loading label={states.loading} className={styles.panel} />;
}

/** A console panel or drawer whose link names nothing this login can open: PanelFailed's place and look, no retry. */
export function PanelMissing({ line }: { line: string }) {
  return (
    <div className={classes(styles.failed, typeLook("body", styles.panelFailed))} role="alert" data-roomed="">
      <p className={styles.message}>{line}</p>
    </div>
  );
}

/**
 * A console panel whose data did not come. `requestId`: the failed call's, for ops to quote; null when none answered.
 * `message` names what did not, where the panel shows the rest.
 */
export function PanelFailed(props: { onRetry: () => void; requestId: string | null; message?: string }) {
  const { onRetry, requestId, message = states.failed } = props;
  const reference = requestId === null ? null : <ErrorRef requestId={requestId} words={states.ref} />;
  return (
    <Failed
      message={message}
      retry={states.retry}
      onRetry={onRetry}
      className={typeLook("body", styles.panelFailed)}
      reference={reference}
    />
  );
}
