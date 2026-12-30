// A job's card or step that did not load, with the way back to Today always at the top: in the home-screen app there is
// no browser Back to fall back on. A job that is not this technician's says so, rather than offering a retry that
// cannot help.

import { ICONS } from "@maneman/brand/icons";
import { classes } from "@maneman/ui/classes";
import { IconButton } from "@maneman/ui/IconButton";
import { ReachOps } from "./ReachOps.tsx";
import { job as copy } from "../content.ts";
import { leaveFor } from "../route.ts";
import frame from "./frame.module.css";
import { Failed } from "./States.tsx";
import styles from "./job-failed.module.css";
import light from "./light.module.css";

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
    <main className={classes(frame.screen, light.paperScreen)} data-look="light">
      <header className={classes(frame.head, light.paperHead)}>
        <IconButton data-leaves="" d={ICONS.back} label={copy.backToToday} onClick={toToday} />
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
