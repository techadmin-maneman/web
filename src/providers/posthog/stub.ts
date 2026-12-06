// PostHog with nothing behind it, for local runs, staging and the tests (docs/posthog/DESIGN.md): each batch is logged
// by its events' names, never a key or a fact, and taken; and so is each person it is told to forget.

import type { Logger } from "../../log.ts";
import type { UsagePlatform, UsageSendOutcome } from "./index.ts";

const TAKEN: UsageSendOutcome = { kind: "sent" };

export function createStubUsage(log: Logger): UsagePlatform {
  return {
    send(events) {
      log.info("usage_stub", { events: events.map(({ event }) => event).join(",") });
      return Promise.resolve(TAKEN);
    },
    forget() {
      log.info("usage_stub_forget", {});
      return Promise.resolve(TAKEN);
    },
    // No cohorts: the console's are seeded where a test needs them.
    consoleCohorts: () => Promise.resolve({ kind: "read", value: [] }),
    cohortKeys: () => Promise.resolve({ kind: "read", value: [] }),
    recentActions: () => Promise.resolve({ kind: "read", value: [] }),
  };
}
