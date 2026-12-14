// What Instagram lets a business do with a message it was sent (docs/decisions/0414-instagram-in-the-inbox.md). The
// console reads the length too, so this file imports nothing of the server's.

/** How long after someone's last message we may still answer, in hours. */
export const INSTAGRAM_REPLY_HOURS = 24;

/** Who an answer given in Instagram's own app is by, which says no name. */
export const IN_INSTAGRAM = "instagram";

/** The most a message may hold, in bytes of UTF-8: a Hindi letter is three. */
const REPLY_MAX_BYTES = 1000;

export const fitsInstagram = (text: string): boolean => new TextEncoder().encode(text).length <= REPLY_MAX_BYTES;
