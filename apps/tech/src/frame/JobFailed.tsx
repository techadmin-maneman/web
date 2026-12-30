// A job's card or step that did not load, with the way back to Today always at the top: in the home-screen app there is
// no browser Back to fall back on. A job that is not this technician's says so, rather than offering a retry that
// cannot help.

import { ScreenHead } from "@maneman/ui/ScreenHead";
import { ReachOps } from "./ReachOps.tsx";
import { job as copy } from "../content.ts";
import { leaveFor } from "../route.ts";
import frame from "./frame.module.css";
import { Failed } from "./States.tsx";
import styles from "./job-failed.module.css";

const toToday = () => {
  leaveFor("/");
};

export function JobFailed({
  failed,
  onRetry,
}: {
  readonly failed: { readonly requestId: string | null; readonly gone: boolean };
  readonly onRetry: () => void;
}) {
  return (
    <main className={frame.screen}>
      <header className={frame.head}>
        <ScreenHead size="page" back={toToday} backLabel={copy.backToToday} />
      </header>
      <div className={styles.body} data-page-end="">
        {failed.gone ? (
          <Failed message={copy.gone} retry={copy.backToToday} onRetry={toToday} />
        ) : (
          <Failed message={copy.failed} retry={copy.retry} onRetry={onRetry} requestId={failed.requestId} />
        )}
        <ReachOps className={styles.reach} />
      </div>
    </main>
  );
}
