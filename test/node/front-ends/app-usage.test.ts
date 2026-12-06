// The client app's use measured by PostHog (apps/app/src/lib/usage.ts): what each turn of the session does to it, so a
// phone handed from one client to the next never joins the second to the first, and a client who turned measurement
// off is never measured again under their key.

import { describe, expect, expectTypeOf, it } from "vitest";
import { nextUsage, type AppUsageEvent } from "../../../apps/app/src/lib/usage.ts";

/** Every key of every member of a union. */
type KeysOf<T> = T extends unknown ? keyof T : never;

const A = "0123456789abcdef0123456789abcdef";
const B = "fedcba9876543210fedcba9876543210";

describe("nextUsage", () => {
  // PostHog starts only once the session is known, so a client who turned measurement off is never measured while it
  // is checked, however slow the check.
  it("starts PostHog once the session is first known, and never before", () => {
    expect(nextUsage(null, { kind: "in", key: A }).at(-1)).toBe("start");
    expect(nextUsage(null, { kind: "in", key: null }).at(-1)).toBe("start");
    expect(nextUsage(null, { kind: "out" }).at(-1)).toBe("start");
    expect(nextUsage({ kind: "out" }, { kind: "in", key: A })).not.toContain("start");
  });

  it("joins a client signed in to their key, measured from the start", () => {
    expect(nextUsage(null, { kind: "in", key: A })).toEqual(["resume", "identify", "start"]);
    expect(nextUsage({ kind: "out" }, { kind: "in", key: A })).toEqual(["resume", "identify"]);
  });

  it("starts a new person once the session ends, however it ends", () => {
    expect(nextUsage({ kind: "in", key: A }, { kind: "out" })).toEqual(["forget"]);
    // Already let go when they turned measurement off.
    expect(nextUsage({ kind: "in", key: null }, { kind: "out" })).toEqual([]);
    // Ended while the app was closed: PostHog may still hold the last client from before, and is told to let them go.
    expect(nextUsage(null, { kind: "out" })).toEqual(["forget", "start"]);
  });

  it("never joins the next client to the last", () => {
    expect(nextUsage({ kind: "in", key: A }, { kind: "in", key: B })).toEqual(["forget", "identify"]);
  });

  // PostHog may still hold the client from before they turned measurement off, on another phone or before the app
  // last closed: they are let go before anything more is sent. Turned on again, the switch's own event joins them.
  it("stops for a client with no key, who turned measurement off, and goes on once they turn it on", () => {
    expect(nextUsage({ kind: "in", key: A }, { kind: "in", key: null })).toEqual(["forget", "stop"]);
    expect(nextUsage(null, { kind: "in", key: null })).toEqual(["forget", "stop", "start"]);
    expect(nextUsage({ kind: "in", key: null }, { kind: "in", key: A })).toEqual(["resume", "identify"]);
  });

  it("does nothing while the session stands as it was", () => {
    expect(nextUsage({ kind: "in", key: A }, { kind: "in", key: A })).toEqual([]);
    expect(nextUsage({ kind: "in", key: null }, { kind: "in", key: null })).toEqual([]);
    expect(nextUsage({ kind: "out" }, { kind: "out" })).toEqual([]);
  });
});

// A field added to an event fails here until it is added to the list, where a reviewer sees it: none may hold a name,
// a number, an area or an address.
describe("AppUsageEvent", () => {
  it("holds a name and nothing personal", () => {
    expectTypeOf<Exclude<KeysOf<AppUsageEvent>, "name" | "purpose" | "on">>().toEqualTypeOf<never>();
  });
});
