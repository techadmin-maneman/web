// The retargeting platforms with nothing behind them, for local runs and the tests
// (docs/decisions/0362-tryon-look-shared.md): each send is logged with its IDs, never an address or a browser, and
// taken. A test can make every send of a platform answer as it says.

import type { Logger } from "../../log.ts";
import type { SendOutcome } from "../conversions/index.ts";
import type { SignalPlatform, SignalToSend } from "./index.ts";

/** What every stub send answers while a test has set it; taken otherwise. */
export const STUB_SIGNAL_ANSWER: { meta: SendOutcome | null; ga4: SendOutcome | null } = { meta: null, ga4: null };

/** Every send the stubs took, for the tests to read. */
export const STUB_SIGNALS_SENT: { platform: "meta" | "ga4"; signal: SignalToSend }[] = [];

export function createStubSignals(platform: "meta" | "ga4", log: Logger): SignalPlatform {
  return {
    send(signal) {
      const answer = STUB_SIGNAL_ANSWER[platform] ?? { kind: "sent" };
      if (answer.kind === "sent") STUB_SIGNALS_SENT.push({ platform, signal });
      log.info("signal_stub", { platform, signal: signal.signal, event_id: signal.eventId, outcome: answer.kind });
      return Promise.resolve(answer);
    },
  };
}
