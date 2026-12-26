// A page's data on its way, and a page whose data did not come. The design draws neither for this app, so they follow
// the client app's shapes (packages/ui/States.tsx) in this app's words and sizes, on the new look's white
// (docs/decisions/0239-technician-light-look.md); as the app opens, and on the camera, the wait is on ink.

import { classes } from "@maneman/ui/classes";
import { ErrorRef } from "@maneman/ui/ErrorRef";
import { Failed as SharedFailed, Loading as SharedLoading } from "@maneman/ui/States";
import { reference, session } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import frame from "./frame.module.css";
import styles from "./states.module.css";
import light from "./light.module.css";

/** A whole screen's data on its way, on the new look's white. */
export function ScreenLoading() {
  return (
    <div className={classes(frame.screen, light.paperScreen)} data-look="light">
      <Loading onPaper />
    </div>
  );
}

export function Loading({ onPaper = false }: { readonly onPaper?: boolean }) {
  return <SharedLoading label={session.checking} ground={onPaper ? "paper" : "ink"} />;
}

/** `requestId`: the failed call's, shown for the technician to quote; null when the API never answered. */
export function Failed({
  message,
  retry,
  onRetry,
  requestId = null,
}: {
  message: string;
  retry: string;
  onRetry: () => void;
  requestId?: string | null;
}) {
  const shown =
    requestId === null ? null : (
      <ErrorRef requestId={requestId} words={reference} className={typeLook("secondary", light.reference)} />
    );
  return (
    <SharedFailed
      message={message}
      retry={retry}
      onRetry={onRetry}
      button="secondary"
      className={styles.failed}
      messageClassName={typeLook("body", light.message)}
      reference={shown}
    />
  );
}
