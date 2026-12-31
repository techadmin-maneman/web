// Something to pay for that did not load on Home, in the place and the look of the line it stands in for: what it is,
// and Try again (./payable-read.ts). Try again never takes `disabled` while it reads, so the keyboard stays on it.

import { useLayoutEffect, useRef, type RefObject } from "react";
import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { errors, home } from "../content.ts";
import { useBackOnline } from "../frame/PageFailed.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./home.module.css";

export function ReadFailed({
  line,
  busy,
  offline,
  onRetry,
  heldFocus,
}: {
  line: string;
  busy: boolean;
  offline: boolean;
  onRetry: () => void;
  /** Set as this goes: whether Try again held the focus. */
  heldFocus: RefObject<boolean>;
}) {
  useBackOnline(offline, onRetry);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const again = button.current;
    return () => {
      heldFocus.current = again !== null && again === document.activeElement;
    };
  }, [heldFocus]);
  return (
    <div role="alert">
      <Card>
        <p className={typeLook("body")}>{line}</p>
        <Button
          variant="secondary"
          size="small"
          inRow
          ref={button}
          className={styles.promptLink}
          busy={busy}
          busyLabel={home.heldBooking.retrying}
          onClick={onRetry}
        >
          {errors.retry}
        </Button>
      </Card>
    </div>
  );
}
