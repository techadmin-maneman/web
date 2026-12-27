// What stands over the sign-in as over every screen: the phone has stopped keeping what is done. The lines only a
// signed-in phone shows are in ./Banners.tsx.

import { Button } from "@maneman/ui/Button";
import { typeLook } from "@maneman/ui/type";
import { formLine } from "@maneman/web-kit/kept-whole";
import { useSyncExternalStore } from "react";
import { broken, unsaved } from "../content/first.ts";
import { isStoreSilent, onStoreSilent } from "../store/failing.ts";
import styles from "./banner.module.css";

/** The phone's own store has stopped answering, so nothing done now would be kept until the app is loaded again. */
export function Unsaved() {
  const silent = useSyncExternalStore(onStoreSilent, isStoreSilent);
  if (!silent) return null;
  return (
    <div className={styles.stopped} data-ground="ink" role="alert">
      <p className={typeLook("body", styles.stoppedLine)}>{formLine(unsaved.line)}</p>
      <Button
        variant="onNavy"
        size="small"
        onClick={() => {
          window.location.reload();
        }}
      >
        {broken.reload}
      </Button>
    </div>
  );
}
