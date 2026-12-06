// PostHog with nothing behind it, for local runs, staging and the tests (docs/posthog/DESIGN.md): each batch is logged
// by its events' names, never a key or a fact, and taken; and so is each person it is told to forget.

import type { Logger } from "../../log.ts";
import type { UsagePlatform, UsageSendOutcome } from "./index.ts";

const TAKEN: UsageSendOutcome = { kind: "sent" };

export function createStubUsage(log: Logger): UsagePlatform {
  return {
    pages: null,
    send(events) {
      log.info("usage_stub", { events: events.map(({ event }) => event).join(",") });
      return Promise.resolve(TAKEN);
    },
    forget() {
      log.info("usage_stub_forget", {});
      return Promise.resolve(TAKEN);
    },
    // No cohorts: the console's are seeded where a test needs them.
    consoleCohorts: () => Promise.resolve({ kind: "read", value: { cohorts: [], next: null, count: 0 } }),
    cohortKeys: () => Promise.resolve({ kind: "read", value: { keys: [], whole: true } }),
    recentEvents: () => Promise.resolve({ kind: "read", value: [] }),
  };
}
