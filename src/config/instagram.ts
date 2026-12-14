// Our Instagram account, whose messages Care read and answer in Chats (docs/decisions/0414-instagram-in-the-inbox.md):
// the Facebook Page it is linked to, through which Meta gives them, and its own ID. Both are public.

import type { Reader } from "./env-reader.ts";
import type { EnvironmentName } from "./environments.ts";

export const INSTAGRAM = { pageId: "1414059831782940", accountId: "17841430364247706" } as const;

/** Meta's own hosts, "lookaside.fbsbx.com" today, where it keeps the photographs people send there. */
export const INSTAGRAM_FILE_HOSTS = /(^|\.)(fbsbx\.com|fbcdn\.net|cdninstagram\.com)$/;

export interface InstagramSettings {
  /** The Page's own access token, which reads and sends this account's messages and nothing else of ours. */
  readonly token: string;
  /** Whose messages are taken: everyone's in production; on staging, which reads the same account, the test accounts'. */
  readonly accounts: "everyone" | readonly string[];
}

/**
 * Null while the Page's token is not set: nothing is read, and no answer goes. Staging reads the account people write to,
 * so it takes the accounts INSTAGRAM_TEST_ACCOUNTS names and nobody else's.
 */
export function readInstagram(read: Reader, environment: EnvironmentName | undefined): InstagramSettings | null {
  const token = read.optionalText("INSTAGRAM_PAGE_TOKEN");
  if (token === null) return null;
  if (environment === "production") return { token, accounts: "everyone" };
  const named = (read.optionalText("INSTAGRAM_TEST_ACCOUNTS") ?? "").split(",");
  return { token, accounts: named.map((name) => name.trim()).filter((name) => name !== "") };
}
