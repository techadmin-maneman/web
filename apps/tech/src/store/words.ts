// What became of the words to clients that have landed, kept by the app and not by a page, until it is closed or the phone
// changes hands: the latest that went to each visit's client at its start (docs/decisions/0145-technician-presets.md).

import type { EventBody } from "../api.ts";
import { sameHands } from "./db.ts";
import type { Queued } from "./replay.ts";

/** How long the API holds the same word back, from its press. */
export const HELD_MS = 10 * 60_000;

/** A word that went: what it said, when it was pressed and when it went. */
export interface Went {
  readonly word: EventBody<"update">;
  readonly pressedAt: number;
  readonly at: string;
}

/** A word the API has answered, whether it sent it, and whether it was pressed in this window. */
export interface Answered {
  readonly event: Queued;
  readonly isSent: boolean;
  readonly isFromHere: boolean;
}

let theirs = sameHands();
const went = new Map<string, Went>();
const pressed = new Set<string>();
/** Answered before the screens that say so were here. */
let unheard: Answered[] = [];
let hear: ((answered: Answered) => void) | null = null;
const listeners = new Set<() => void>();

/** Nothing of whoever had the phone before is told to whoever has it now. */
function forgetOthers(): void {
  if (theirs()) return;
  theirs = sameHands();
  went.clear();
  pressed.clear();
  unheard = [];
}

const keyOf = (jobId: string, startsAt: string): string => `${jobId} ${startsAt}`;

/** The latest word that went to the visit's client at this start. */
export function lastWent(jobId: string, startsAt: string): Went | undefined {
  forgetOthers();
  return went.get(keyOf(jobId, startsAt));
}

export function onWent(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function pressedHere({ id }: Queued): void {
  forgetOthers();
  pressed.add(id);
}

/** The one that says what became of each word, told of any answered before it was here. */
export function hearAnswered(listener: (answered: Answered) => void): () => void {
  forgetOthers();
  hear = listener;
  const waiting = unheard;
  unheard = [];
  for (const each of waiting) listener(each);
  return () => {
    if (hear === listener) hear = null;
  };
}

/** Whether the API's answer to a word says it was sent. */
export const isSentIn = (body: unknown): boolean => (body as { readonly sent?: unknown } | null)?.sent === true;

const isRepeat = (last: Went | undefined, word: Went["word"], pressedAt: number): boolean =>
  last?.word.preset === word.preset && last.word.minutes === word.minutes && pressedAt - last.pressedAt <= HELD_MS;

export function wordAnswered(event: Queued, isSent: boolean): void {
  forgetOthers();
  if (isSent && event.starts_at !== null) {
    const word = event.body as EventBody<"update">;
    const key = keyOf(event.job_id, event.starts_at);
    // The same again so soon was not sent twice: what the client has is the first, and it is held back from that press.
    if (!isRepeat(went.get(key), word, event.queued_at))
      went.set(key, { word, pressedAt: event.queued_at, at: new Date().toISOString() });
    for (const listener of listeners) listener();
  }
  const answered = { event, isSent, isFromHere: pressed.delete(event.id) };
  if (hear === null) unheard.push(answered);
  else hear(answered);
}
