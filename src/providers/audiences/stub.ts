// The Converted clients lists with nothing behind them, for local runs and the tests
// (docs/decisions/0355-converted-clients-audiences.md): each call is logged, the hash never, and done. A test can make
// every call answer as it says, as a platform that is down or refuses our account does.

import type { Logger } from "../../log.ts";
import type { AudienceList, AudienceOutcome, AudiencePlatform } from "./index.ts";

/** What every stub call answers while a test has set it; done otherwise. */
export const STUB_AUDIENCE_ANSWER: Record<AudiencePlatform, AudienceOutcome | null> = { google: null, meta: null };

/** Every call the stubs took, for the tests to read. */
export const STUB_AUDIENCE_CALLS: { platform: AudiencePlatform; adding: boolean; hash: string }[] = [];

export function createStubAudience(platform: AudiencePlatform, log: Logger): AudienceList {
  const call = (hash: string, adding: boolean): Promise<AudienceOutcome> => {
    STUB_AUDIENCE_CALLS.push({ platform, adding, hash });
    log.info("audience_stub", { platform, adding });
    return Promise.resolve(STUB_AUDIENCE_ANSWER[platform] ?? { kind: "done" });
  };
  return {
    add: (hash) => call(hash, true),
    remove: (hash) => call(hash, false),
  };
}
