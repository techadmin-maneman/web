// The panel of a step that waits on the client (./FitApproval.tsx, ./SignOff.tsx): what they are to do, in their own app.
// While the ask is still on the phone it says what there is to upload instead, in the same room, so nothing moves as it
// goes.

import { classes } from "@maneman/ui/classes";
import { useUnsent } from "../frame/SyncLabel.tsx";
import { typeLook } from "@maneman/ui/type";
import { DoneLine } from "./DoneLine.tsx";
import styles from "./ask-waiting.module.css";

export function AskWaiting(props: {
  readonly jobId: string;
  readonly title: string;
  readonly line: string;
  /** What was asked for is given: the title has the mark of a thing done. */
  readonly isDone?: boolean;
  /** What there is to upload, while the ask is on the phone; null once it has gone. */
  readonly unsent: string | null;
  /** The step's action was pressed while it waits: it takes the reader here, and nothing turns red. */
  readonly isMissed?: boolean;
}) {
  const { title, line, unsent } = props;
  const { stopped } = useUnsent(props.jobId);
  return (
    <div className={styles.panel} tabIndex={-1} data-missing={props.isMissed === true ? "" : undefined}>
      <div className={classes(styles.words, unsent !== null && styles.room)}>
        {props.isDone === true ? (
          <DoneLine>{title}</DoneLine>
        ) : (
          <p className={typeLook("card", styles.title)}>{title}</p>
        )}
        <p className={typeLook("body", styles.line)}>{line}</p>
      </div>
      {unsent !== null && (
        <p className={classes(typeLook("card", styles.title), stopped > 0 && styles.stopped)}>{unsent}</p>
      )}
    </div>
  );
}
