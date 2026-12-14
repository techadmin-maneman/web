// A chat with an Instagram account (docs/decisions/0414-instagram-in-the-inbox.md) has no number, so what it is kept
// under, conversations.mobile_e164, holds Instagram's own ID for the account, as our account alone is given it. It is
// written and read here, and everything that calls, texts or matches a number leaves it alone (hasNumber,
// ./has-number.ts).

const KEY = "instagram:";

/** What the chat with an account is kept under. */
export const instagramKey = (accountId: string): string => `${KEY}${accountId}`;

/** The account a chat is with; null for one on a number, or with nobody any more. */
export const instagramAccountOf = (stored: string): string | null =>
  stored.startsWith(KEY) ? stored.slice(KEY.length) : null;

/** In SQL, the name of the account the chat `c` is with, as the console is given it: '' for one with none, null off Instagram. */
export const accountNameSql = (c: string): string =>
  `iif(${c}.mobile_e164 LIKE '${KEY}%', COALESCE(${c}.instagram_name, ''), NULL)`;

/** In SQL, whether a chat's `column` is an Instagram account's. */
export const onInstagramSql = (column: string): string => `${column} LIKE '${KEY}%'`;
