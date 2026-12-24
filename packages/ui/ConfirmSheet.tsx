// A question asked before a tap that cannot be taken back: closing a job as a
// no-show, which can bring the client a charge, and deleting work the phone
// has not sent. A sheet, so the rest of the screen cannot be reached until it
// is answered, and the way back is at the foot, where a thumb is. Escape or a
// phone's back gesture says no; a tap beside it says nothing. It opens on the
// safe answer, so a stray Enter or a tap already on its way keeps the work.
//
// Neither answer is gold: the screen's one primary action is behind it. It is drawn on the ink-night ground, or on paper
// (`onPaper`), as the technician app asks every question, where the safe answer is the filled one: first, or last where
// the design puts it nearest the thumb (`safeLast`).

import { useId, useLayoutEffect, useRef } from "react";
import { Button } from "./Button.tsx";
import { classes } from "./classes.ts";
import { Sheet } from "./Sheet.tsx";
import { typeLook } from "./type.ts";
import styles from "./confirm-sheet.module.css";

type Ground =
  | { readonly onPaper?: false; readonly body: string; readonly safeLast?: never; readonly quietYes?: never }
  | {
      readonly onPaper: true;
      /** What the tap does, where the title and the answers do not say it. */
      readonly body?: string | undefined;
      /** The risky answer first and the safe one last, filled. */
      readonly safeLast?: boolean;
      /** The answer that cannot be taken back, said quietly (./Button.tsx's `dangerQuiet`). */
      readonly quietYes?: boolean;
    };

export function ConfirmSheet({
  title,
  body,
  yes,
  no,
  onYes,
  onNo,
  onPaper = false,
  safeLast = false,
  quietYes = false,
}: {
  readonly title: string;
  readonly yes: string;
  readonly no: string;
  readonly onYes: () => void;
  readonly onNo: () => void;
} & Ground) {
  const titleId = useId();
  const safe = useRef<HTMLButtonElement>(null);

  // After the sheet has opened, which puts the focus on its first button.
  useLayoutEffect(() => {
    safe.current?.focus();
  }, []);

  // The safe answer, filled, on paper: first, or last where `safeLast` puts it nearest the thumb.
  const keep = (
    <Button ref={safe} variant="primary" size="action" className={styles.no} onClick={onNo}>
      {no}
    </Button>
  );

  return (
    <Sheet labelledBy={titleId} rises={false} outsideTapCloses={false} onCancel={onNo}>
      <div className={classes(styles.sheet, onPaper && styles.paper)} data-ground={onPaper ? "card" : "ink"}>
        <h2 className={typeLook("section", styles.title)} id={titleId}>
          {title}
        </h2>
        {body !== undefined && <p className={typeLook("body", styles.body)}>{body}</p>}
        {onPaper ? (
          <div className={styles.answers}>
            {!safeLast && keep}
            <Button variant={quietYes ? "dangerQuiet" : "danger"} size="action" className={styles.yes} onClick={onYes}>
              {yes}
            </Button>
            {safeLast && keep}
          </div>
        ) : (
          <>
            <Button variant="dangerOnInk" size="action" className={styles.yes} onClick={onYes}>
              {yes}
            </Button>
            <Button ref={safe} variant="outlineOnInk" size="action" className={styles.no} onClick={onNo}>
              {no}
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}
