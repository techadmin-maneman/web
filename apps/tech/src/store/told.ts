// What each visit's client has been told from this phone, for as long as the API sends nobody the same word twice
// (REPEAT_MINUTES, src/domain/messages/technician-updates.ts): Today and the job, left and opened again, still mark a word
// that went. In the open app's memory alone, by visit; signing out forgets it.

import type { EventBody } from "../api.ts";

type Preset = EventBody<"update">["preset"];
type Told = Readonly<Partial<Record<Preset, { readonly words: string; readonly at: string }>>>;

const REPEAT_MS = 10 * 60_000;
const told = new Map<string, Told>();
/** When each word was last pressed whose answer has not said that it did not go, by visit and words. */
const pressed = new Map<string, number>();

const isLately = (at: number | undefined): boolean => at !== undefined && Date.now() - at < REPEAT_MS;

/** The words that went to the visit's client in the last ten minutes. */
export const toldOf = (jobId: string): Told =>
  Object.fromEntries(Object.entries(told.get(jobId) ?? {}).filter(([, { at }]) => isLately(Date.parse(at))));

export function keepTold(jobId: string, preset: Preset, words: string): void {
  told.set(jobId, { ...told.get(jobId), [preset]: { words, at: new Date().toISOString() } });
}

/** Notes a press, and answers whether the same words may have gone from one in the ten minutes before it. */
export function pressedLately(jobId: string, words: string): boolean {
  const key = `${jobId} ${words}`;
  const isAgain = isLately(pressed.get(key));
  pressed.set(key, Date.now());
  return isAgain;
}

/** The API's answer: this press sent nothing, and none before it had. */
export const neverWent = (jobId: string, words: string): boolean => pressed.delete(`${jobId} ${words}`);

export function forgetTold(): void {
  told.clear();
  pressed.clear();
}
