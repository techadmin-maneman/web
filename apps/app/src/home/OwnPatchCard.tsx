// The line a client accepts once before we service a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md), beneath the visit it is for until they have: the technician cannot
// start before it.

import { focusIfLost } from "@maneman/ui/arrival";
import { Button } from "@maneman/ui/Button";
import { capsLook } from "@maneman/ui/Caps";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { home } from "../content.ts";
import { useSession } from "../session.ts";
import styles from "./home.module.css";

export function OwnPatchCard() {
  const { refresh, offline } = useSession();
  const [busy, once] = useOneAtATime();
  const [accepted, setAccepted] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = home.ownPatch;
  const accept = () =>
    once(async () => {
      const answer = await api.acceptOwnPatch();
      setFailed(!answer.ok);
      setAccepted(answer.ok);
      if (answer.ok) refresh();
    });
  // It goes with the button that held the focus, at once rather than as Home is read again.
  useEffect(() => {
    if (accepted) focusIfLost(document.querySelector("h1"), { preventScroll: true });
  }, [accepted]);
  if (accepted) return null;
  return (
    <section className={styles.prompt} aria-labelledby="own-patch">
      <h2 className={capsLook(styles.promptTitle)} id="own-patch">
        {copy.title}
      </h2>
      <p className={styles.promptLine}>{copy.line}</p>
      {failed && <InlineMessage tone="error">{copy.failed}</InlineMessage>}
      <Button
        variant="primary"
        size="action"
        className={styles.accept}
        busy={busy}
        disabled={offline}
        onClick={() => void accept()}
      >
        {copy.agree}
      </Button>
    </section>
  );
}
