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
  it("joins a client signed in to their key, measured from the start", () => {
    expect(nextUsage(null, { kind: "in", key: A })).toEqual(["resume", "identify"]);
    expect(nextUsage({ kind: "out" }, { kind: "in", key: A })).toEqual(["resume", "identify"]);
  });

  it("starts a new person once the session ends, however it ends", () => {
    expect(nextUsage({ kind: "in", key: A }, { kind: "out" })).toEqual(["forget"]);
    // Ended while the app was closed: PostHog may still hold the last client from before, and is told to let them go.
    expect(nextUsage(null, { kind: "out" })).toEqual(["forget"]);
  });

  it("never joins the next client to the last", () => {
    expect(nextUsage({ kind: "in", key: A }, { kind: "in", key: B })).toEqual(["forget", "identify"]);
  });

  it("stops for a client with no key, who turned measurement off, and goes on once they turn it on", () => {
    expect(nextUsage({ kind: "in", key: A }, { kind: "in", key: null })).toEqual(["forget", "stop"]);
    expect(nextUsage(null, { kind: "in", key: null })).toEqual(["stop"]);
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
