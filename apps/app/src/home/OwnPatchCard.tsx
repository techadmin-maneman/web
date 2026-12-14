// The line on a patch we did not supply, as Home asks for it (./own-patch-ask.ts): beneath the visit it is for, and on
// the live card once the technician is waiting for it.

import { Button } from "@maneman/ui/Button";
import { capsLook } from "@maneman/ui/Caps";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { home } from "../content.ts";
import styles from "./home.module.css";
import live from "./live-card.module.css";
import type { OwnPatchAsk } from "./own-patch-ask.ts";

const copy = home.ownPatch;

function Agree({ ask, className }: { readonly ask: OwnPatchAsk; readonly className?: string | undefined }) {
  return (
    <Button
      variant="primary"
      size="action"
      className={className}
      busy={ask.busy}
      disabled={ask.offline}
      onClick={ask.accept}
    >
      {copy.agree}
    </Button>
  );
}

export function OwnPatchCard({ ask }: { readonly ask: OwnPatchAsk }) {
  return (
    <section className={styles.prompt} aria-labelledby="own-patch">
      <h2 className={capsLook(styles.promptTitle)} id="own-patch">
        {copy.title}
      </h2>
      <p className={styles.promptLine}>{copy.line}</p>
      {ask.failed && <InlineMessage tone="error">{copy.failed}</InlineMessage>}
      <Agree ask={ask} className={styles.accept} />
    </section>
  );
}

/** The same on the live card, beneath its title, drawn as its other panels are. */
export function OwnPatchPanel({ ask }: { readonly ask: OwnPatchAsk }) {
  return (
    <div className={live.panel}>
      <p className={live.panelLine}>{copy.line}</p>
      <Agree ask={ask} />
      {ask.failed && (
        <p className={live.problem} role="alert">
          {copy.failed}
        </p>
      )}
    </div>
  );
}
