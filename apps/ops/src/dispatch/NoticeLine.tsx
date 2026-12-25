import { Button } from "@maneman/ui/Button";
import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { dispatch } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./notice-line.module.css";
import type { Notice } from "./landing.ts";

/** What a move did or why it was refused; a call still to make carries the button that records it. */
export function NoticeLine({
  notice,
  onTold,
}: {
  notice: Notice;
  onTold: (moveId: string, name: string) => Promise<void>;
}) {
  const done = notice.tone === "done";
  return (
    <div
      className={done ? typeLook("body", styles.done) : typeLook("body", styles.refusal)}
      role={done ? "status" : "alert"}
    >
      <p className={styles.noticeText}>{notice.text}</p>
      {notice.call !== null && (
        <Button
          icon={ACTION_ICONS.phoneOutgoing}
          variant="secondary"
          size="small"
          onClick={() => {
            if (notice.call !== null) void onTold(notice.call.moveId, notice.call.name);
          }}
        >
          {dispatch.landing.told}
        </Button>
      )}
    </div>
  );
}
