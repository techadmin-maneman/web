// Beside a client's name, the number their chat is on where it is not the one they sign in with: each of their numbers
// has a chat of its own (docs/decisions/0397-merging-two-clients.md). With no name, the number stands in its place.

import { typeLook } from "@maneman/ui/type";
import { hasName } from "@rules/lib/person-name.ts";
import { phoneWords } from "../lib/phone.ts";
import type { Conversation } from "./care-api.ts";
import styles from "./care.module.css";

export function SecondNumber({ chat }: { chat: Conversation }) {
  if (!chat.second_number || !hasName(chat.person?.name ?? "")) return null;
  return (
    <>
      {" "}
      <span className={typeLook("caption", styles.secondNumber)}>{phoneWords(chat.mobile)}</span>
    </>
  );
}
