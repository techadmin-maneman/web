import { Notice } from "@maneman/ui/Notice";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { dispatch } from "../content.ts";
import type { Notice as Said } from "./landing.ts";
import styles from "./dispatch-screen.module.css";

/** A call a move left ops to make, kept over the board, and the button that records it where it is of a move. */
export function CallToMake({
  notice,
  onTold,
}: {
  notice: Said;
  onTold: (moveId: string, name: string) => Promise<void>;
}) {
  const [busy, once] = useOneAtATime();
  const { call } = notice;
  return (
    <Notice
      className={styles.overBoard}
      tone={notice.tone === "done" ? "warning" : "bad"}
      icon={notice.tone === "done" ? "info" : undefined}
      live
      action={
        call === null
          ? undefined
          : { label: dispatch.landing.told, busy, onPress: () => void once(() => onTold(call.moveId, call.name)) }
      }
    >
      {notice.text}
    </Notice>
  );
}
