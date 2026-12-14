// Who a chat is with, as the inbox's list, its head and the column beside it all name them: one of our technicians, the
// client, or, for one with no name, their number; on Instagram, which gives none, their account, with its mark
// (docs/decisions/0414-instagram-in-the-inbox.md).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Icon } from "@maneman/ui/Icon";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { hasName } from "@rules/lib/person-name.ts";
import { care as copy } from "../content/care.ts";
import { calledOf } from "../lib/called.ts";
import type { Conversation } from "./care-api.ts";
import styles from "./care.module.css";

/** Their account's name on Instagram, or that it is one there. */
export const accountOf = (name: string): string => (name === "" ? copy.instagram.unnamed : name);

export function nameIn({ person, mobile, instagram }: Conversation): string {
  const name = person?.name ?? "";
  return instagram === null || hasName(name) ? calledOf(name, mobile) : accountOf(instagram);
}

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
