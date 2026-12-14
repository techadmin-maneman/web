// Beside a client's name, the number their chat is on where it is not the one they sign in with, and that it has none once
// that number was taken off them: each of their numbers has a chat of its own
// (docs/decisions/0397-merging-two-clients.md). With no name, the number stands in its place.

import { typeLook } from "@maneman/ui/type";
import { hasName } from "@rules/lib/person-name.ts";
import { NO_NUMBER } from "../content/common.ts";
import { phoneWords } from "../lib/phone.ts";
import type { Conversation } from "./care-api.ts";
import styles from "./care.module.css";

/** Whether the chat is on the number its client signs in with, or on no number at all, which then goes unsaid. */
export const isOnTheirOwn = (chat: Conversation): boolean =>
  chat.instagram !== null || (!chat.second_number && phoneWords(chat.mobile) !== NO_NUMBER);

export function SecondNumber({ chat }: { chat: Conversation }) {
  if (isOnTheirOwn(chat) || !hasName(chat.person?.name ?? "")) return null;
  return (
    <>
      {" "}
      <span className={typeLook("caption", styles.secondNumber)}>{phoneWords(chat.mobile)}</span>
    </>
  );
}
