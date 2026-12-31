// What is said of a reply or a note in a chat (docs/decisions/0130-replies-from-the-care-inbox.md): once it went, and why
// it was refused; the same where it is written (./Composer.tsx) and where it is sent again (./SendAgain.tsx).

import { hasNumber } from "@rules/lib/has-number.ts";
import type { ChatThread } from "./care-api.ts";
import { care as copy } from "../content/care.ts";

const { compose } = copy;

/** Whether what is typed goes to the client, or stays in the chat as a note for the team. */
export type Mode = "reply" | "note";

/** What became of the chat's last reply. */
function lastReply(thread: ChatThread) {
  const last = thread.items.findLast((item) => item.kind === "out");
  return last?.kind === "out" ? last.delivery : null;
}

/**
 * What is said once it went: a note added; a reply sent, or that it did not reach the client, with no call asked for to
 * one who asked us not to contact them, or where the chat has no number, as on Instagram. `became` is what became of the
 * reply meant, the chat's last where none is given.
 */
export function saidOf(mode: Mode, thread: ChatThread, became = lastReply(thread)): string {
  if (mode === "note") return compose.noted;
  const { no_contact: never, mobile, instagram } = thread.conversation;
  if (became === "unconfirmed") return instagram === null ? compose.unconfirmed : compose.unconfirmedThere;
  if (became !== "failed") return compose.sent;
  return never || !hasNumber(mobile) ? compose.failedNoCall : compose.failed;
}

/** Why a reply was refused: in Instagram's own words there, and with no call asked for to one who asked for none. */
export function errorsOf({ onInstagram, noContact }: { readonly onInstagram: boolean; readonly noContact: boolean }) {
  if (onInstagram) return { ...copy.errors, ...copy.instagram.reply };
  return noContact ? { ...copy.errors, window_closed: copy.windowClosedNoCall } : copy.errors;
}
