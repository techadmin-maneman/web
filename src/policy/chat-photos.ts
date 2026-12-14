// The photographs in a Care chat (docs/decisions/0410-photos-in-the-chat.md): how large one may be, how long the link
// WhatsApp reads one by lasts, and how often a client's is asked for again.

import { DAY_MS, HOUR_MS, MINUTE_MS } from "../lib/durations.ts";

/** WhatsApp's own limit for a picture, which a client's can reach. */
export const CLIENT_PHOTO_BYTES = 5 * 1024 * 1024;

/** The most words WhatsApp takes beneath a picture. */
export const CAPTION_MAX_CHARS = 1024;

/** How long the link a photograph is sent by may be read: WhatsApp reads it as it sends. */
export const PHOTO_LINK_MS = HOUR_MS;

/** How long a photograph uploaded and never sent is kept. */
export const UNSENT_PHOTO_MS = DAY_MS;

/** The waits before a client's photograph is asked for again, after each try that failed; then it is lost. */
const TRY_AGAIN_AFTER = [5 * MINUTE_MS, 15 * MINUTE_MS, HOUR_MS, 6 * HOUR_MS, DAY_MS, 2 * DAY_MS, 4 * DAY_MS] as const;

/** When a photograph asked for `tries` times is asked for next; null once it is given up. */
export const nextTryAt = (tries: number, now: Date): Date | null => {
  const wait = TRY_AGAIN_AFTER[tries - 1];
  return wait === undefined ? null : new Date(now.getTime() + wait);
};

/** What a photograph reads as wherever only words are shown, its caption after it: the inbox's list, an export. */
export const PHOTO_LINE = "Sent a photo";

/** What several in one message on Instagram read as: the first is kept, and the others are there. */
export const photosLine = (count: number): string => `Sent ${String(count)} photos`;
export const isSeveralPhotos = (words: string): boolean => /^Sent \d+ photos(?:: |$)/.test(words);

export const photoWords = (caption: string | undefined): string =>
  caption === undefined || caption === "" ? PHOTO_LINE : `${PHOTO_LINE}: ${caption}`;

/** The caption of a message filed as a photograph, "" for none; null for any other words. */
export function captionOf(words: string): string | null {
  if (words === PHOTO_LINE) return "";
  return words.startsWith(`${PHOTO_LINE}: `) ? words.slice(PHOTO_LINE.length + 2) : null;
}
