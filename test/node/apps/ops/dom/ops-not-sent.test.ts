// What a no-show and its dispute say of a message skipped for want of a yes (apps/ops/src/payments/not-sent.ts): the
// client's no only where one of theirs stands, else that the number is somebody else's, else no more than that it was not sent.

import { expect, it } from "vitest";
import { noShows } from "../../../../../apps/ops/src/content.ts";
import { notDeliveredOf } from "../../../../../apps/ops/src/payments/not-sent.ts";

it.each([
  [{ said_no: true, number_wrong: true }, noShows.queue.message.no_consent],
  [{ said_no: false, number_wrong: true }, noShows.queue.message.number_wrong],
  [{ said_no: false, number_wrong: false }, noShows.queue.message.not_sent],
  [{}, noShows.queue.message.no_consent],
])("says of a no-show's message skipped for want of a yes, with %o: %s", (why, words) => {
  expect(notDeliveredOf({ message_state: "no_consent", ...why })).toBe(words);
  // One that went, or failed, is never put down to the number.
  expect(notDeliveredOf({ message_state: "delivered", ...why })).toBe(noShows.queue.message.sent);
  expect(notDeliveredOf({ message_state: "not_sent", ...why })).toBe(noShows.queue.message.not_sent);
});
