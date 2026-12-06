// PostHog with nothing behind it, for local runs, staging and the tests (docs/posthog/DESIGN.md): each batch is logged
// by its events' names and counted, never a key or a fact, and taken; and so is each person it is told to forget. A
// test can make every call answer as it says.

import type { Logger } from "../../log.ts";
import type { UsageEventToSend, UsagePlatform, UsageSendOutcome } from "./index.ts";

/** What every stub batch answers while a test has set it; taken otherwise. */
export const STUB_USAGE_ANSWER: { answer: UsageSendOutcome | null } = { answer: null };

/** Every batch the stub took, for the tests to read. */
export const STUB_USAGE_SENT: (readonly UsageEventToSend[])[] = [];

/** Every key the stub was told to forget, for the tests to read. */
export const STUB_USAGE_FORGOTTEN: string[] = [];

export function createStubUsage(log: Logger): UsagePlatform {
  return {
    send(events) {
      const answer = STUB_USAGE_ANSWER.answer ?? { kind: "sent" };
      if (answer.kind === "sent") STUB_USAGE_SENT.push(events);
      log.info("usage_stub", { events: events.map(({ event }) => event).join(","), outcome: answer.kind });
      return Promise.resolve(answer);
    },
    forget(key) {
      const answer = STUB_USAGE_ANSWER.answer ?? { kind: "sent" };
      if (answer.kind === "sent") STUB_USAGE_FORGOTTEN.push(key);
      log.info("usage_stub_forget", { outcome: answer.kind });
      return Promise.resolve(answer);
    },
  };
}
