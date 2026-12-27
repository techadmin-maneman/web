// What stands in for a screen that failed to draw (packages/ui/ErrorBoundary.tsx):
// a technician at a door has no way to see why the page went blank, so this
// says so, and offers a reload. The reload loses nothing: the outbox and the
// frames are in IndexedDB, not in the page (apps/tech/src/store/outbox.ts).
// It is drawn in the new look, on paper (docs/decisions/0246-closed-and-sent-back.md).

import { Broken } from "@maneman/ui/Broken";
import { Button } from "@maneman/ui/Button";
import { ErrorBoundary as SharedBoundary } from "@maneman/ui/ErrorBoundary";
import { reportRenderError } from "@maneman/web-kit/client-errors";
import type { ReactNode } from "react";
import { broken as copy } from "../content/first.ts";
import styles from "./error-boundary.module.css";

const reload = () => {
  window.location.reload();
};

const failure = (
  <main className={styles.broken} data-look="light">
    <Broken
      title={copy.message}
      main={
        <Button variant="primary" size="small" onClick={reload}>
          {copy.reload}
        </Button>
      }
    />
  </main>
);

export function ErrorBoundary({ children }: { children: ReactNode }) {
  return (
    <SharedBoundary fallback={failure} onError={reportRenderError}>
      {children}
    </SharedBoundary>
  );
}
