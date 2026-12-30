// The Tasks board's line for a move the client has not heard of names why, so ops know whether they never agreed to
// WhatsApp or the message failed.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatch } from "../../../../apps/ops/src/content.ts";
import { untoldMoveOf } from "../../../../apps/ops/src/tasks/untold-move.ts";
import { plain } from "../../front-ends/plain-text.ts";

// The year its days are in, so that none of them is said with it.
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-09-21T06:00:00Z"), toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("an untold move on the Tasks board", () => {
  it("says the client has not agreed to WhatsApp", () => {
    expect(plain(untoldMoveOf({ starts_at: "2026-09-23T03:30:00.000Z", reason: "no_consent" }))).toBe(
      "Moved to Wed 23 Sep, 9:00 am · doesn’t take WhatsApp updates",
    );
  });

  it.each([
    ["no_consent", { said_no: true, number_wrong: false }, "doesn’t take WhatsApp updates"],
    ["no_consent", { said_no: true, number_wrong: true }, "wrong number"],
    ["no_consent", { said_no: false, number_wrong: true }, "wrong number"],
    ["no_consent", { said_no: false, number_wrong: false }, "not told"],
    ["not_sent", { said_no: false, number_wrong: false }, "WhatsApp failed"],
    ["not_sent", { said_no: false, number_wrong: true }, "wrong number"],
  ] as const)("says why, %s with %o: %s", (reason, why, words) => {
    expect(plain(untoldMoveOf({ starts_at: "2026-09-23T03:30:00.000Z", reason, ...why }))).toBe(
      `Moved to Wed 23 Sep, 9:00 am · ${words}`,
    );
  });

  it("says the WhatsApp did not go, for a client who had agreed", () => {
    expect(plain(untoldMoveOf({ starts_at: "2026-09-23T03:30:00.000Z", reason: "not_sent" }))).toBe(
      "Moved to Wed 23 Sep, 9:00 am · WhatsApp failed",
    );
  });
});

describe("the move’s notice", () => {
  it("says the message is on its way, not that it was sent", () => {
    expect(dispatch.landing.moved.messaged).toBe("Moved. WhatsApp message on its way.");
  });
});
