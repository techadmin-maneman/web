// What stands in for a page that failed to draw (packages/ui/ErrorBoundary.tsx).
// React leaves the screen blank when a render throws, and a client has no way
// to see why: this says so, and offers a reload and Home. Nothing is lost by
// either, since the app keeps nothing but Home on the phone.

import { Broken } from "@maneman/ui/Broken";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { ErrorBoundary as SharedBoundary } from "@maneman/ui/ErrorBoundary";
import { reportRenderError } from "@maneman/web-kit/client-errors";
import type { ReactNode } from "react";
import { broken } from "../content.ts";
import styles from "./states.module.css";

const reload = () => {
  window.location.reload();
};

const failure = (
  <main className={styles.failed} data-ground="card">
    <Broken
      level={1}
      title={broken.message}
      main={
        <Button variant="primary" size="small" onClick={reload}>
          {broken.reload}
        </Button>
      }
      // A whole page load, so a failure round App itself is left behind too.
      other={
        <ButtonLink variant="secondary" size="small" href="/">
          {broken.home}
        </ButtonLink>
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
