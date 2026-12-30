import type { NoShowCase } from "../api.ts";
import { noShows } from "../content.ts";

/** What became of a message never delivered. One skipped for want of a yes is their no only where one of theirs stands. */
export function notDeliveredOf(each: Pick<NoShowCase, "message_state" | "said_no" | "number_wrong">): string {
  const copy = noShows.queue.message;
  if (each.message_state === "delivered") return copy.sent;
  if (each.message_state !== "no_consent" || each.said_no !== false) return copy[each.message_state];
  return each.number_wrong === true ? copy.number_wrong : copy.not_sent;
}
