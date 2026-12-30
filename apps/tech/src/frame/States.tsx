// A page's data on its way, and a page whose data did not come: the shared parts, in this app's words.

import { ErrorRef } from "@maneman/ui/ErrorRef";
import { Failed as SharedFailed, Loading as SharedLoading, type LoadingShape } from "@maneman/ui/States";
import { reference, session } from "../content/first.ts";
import frame from "./frame.module.css";

/** A whole screen's data on its way. */
export function ScreenLoading() {
  return (
    <div className={frame.screen}>
      <Loading />
    </div>
  );
}

export function Loading({ shape }: { readonly shape?: LoadingShape }) {
  return <SharedLoading label={session.checking} shape={shape} />;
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
  const shown = requestId === null ? null : <ErrorRef requestId={requestId} words={reference} />;
  return <SharedFailed message={message} retry={retry} onRetry={onRetry} button="secondary" reference={shown} />;
}
