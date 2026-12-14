// Instagram's mark, beside the name of whoever writes there (docs/decisions/0414-instagram-in-the-inbox.md). What they are
// called is ../lib/chat-called.ts.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Icon } from "@maneman/ui/Icon";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { care as copy } from "../content/care.ts";
import type { Conversation } from "./care-api.ts";
import styles from "./care.module.css";

/** Beside the name of whoever writes on Instagram. */
export function InstagramMark({ chat }: { readonly chat: Conversation }) {
  if (chat.instagram === null) return null;
  return (
    <>
      {" "}
      <span className={styles.instagram}>
        <Icon d={ACTION_ICONS.instagram} size="sm" />
        <VisuallyHidden>{copy.instagram.mark}</VisuallyHidden>
      </span>
    </>
  );
}
