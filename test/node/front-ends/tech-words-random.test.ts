// What the technician app keeps of the words to clients that have landed (apps/tech/src/store/words.ts), in random orders of
// what may happen to it, the same for a seed each time: words pressed here and in another window, answered sent or not, the
// screens that say so coming and going, the phone changing hands. After each, it is held against the whole story told again
// from its start.

import { expect, it } from "vitest";
import { clearing } from "../../../apps/tech/src/store/db.ts";
import type { Queued } from "../../../apps/tech/src/store/replay.ts";
import {
  type Answered,
  hearAnswered,
  lastWent,
  onWent,
  pressedHere,
  wordAnswered,
} from "../../../apps/tech/src/store/words.ts";

const SEEDS = Array.from({ length: 60 }, (_, seed) => seed + 1);
const STEPS = 40;
const MINUTE = 60_000;
const VISITS = ["a", "b"] as const;
const STARTS = ["2030-07-01T05:00:00.000Z", "2030-07-02T05:00:00.000Z"] as const;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Happened =
  | { readonly what: "pressed here"; readonly event: Queued }
  | { readonly what: "answered"; readonly event: Queued; readonly isSent: boolean }
  | { readonly what: "changed hands" };

/** Since the phone last changed hands: the last word sent of each visit at each start, and how each answer is to be told. */
function toldFrom(story: readonly Happened[]) {
  const own = story.slice(story.findLastIndex(({ what }) => what === "changed hands") + 1);
  const answers = own.flatMap((each, at) =>
    each.what === "answered"
      ? [
          {
            event: each.event,
            isSent: each.isSent,
            isFromHere: own
              .slice(0, at)
              .some((before) => before.what === "pressed here" && before.event.id === each.event.id),
          },
        ]
      : [],
  );
  // The same word again within ten minutes tells the client nothing: the one they have is the first.
  const last = (visit: string, start: string) =>
    answers
      .filter(({ event, isSent }) => isSent && event.job_id === visit && event.starts_at === start)
      .map(({ event }) => event)
      .reduce<Queued | undefined>((held, event) => {
        const isRepeat =
          held !== undefined &&
          JSON.stringify(held.body) === JSON.stringify(event.body) &&
          event.queued_at - held.queued_at <= 10 * MINUTE;
        return isRepeat ? held : event;
      }, undefined);
  return { answers, last };
}

it.each(SEEDS)("keeps the last word that went and tells each answer once, in any order, seed %i", (seed) => {
  const next = numbers(seed);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)] as T;
  clearing();
  const story: Happened[] = [{ what: "changed hands" }];
  let waiting: Queued[] = [];
  let told: Answered[] = [];
  const screens: { leave: (() => void) | null } = { leave: null };
  let presses = 0;
  let marked = 0;
  let sent = 0;
  const stop = onWent(() => (marked += 1));

  const happen: Record<string, () => void> = {
    press: () => {
      presses += 1;
      const event = {
        id: `${String(seed)}/${String(presses)}`,
        job_id: pick(VISITS),
        starts_at: pick(STARTS),
        kind: "update",
        state: "waiting",
        body: { preset: pick(["on_the_way", "running_late"]), minutes: pick([10, 20, 45]) },
        queued_at: presses * 2 * MINUTE,
      } as unknown as Queued;
      waiting.push(event);
      // The other window's words are answered here too, where this one's round sends them.
      if (next() < 0.3) return;
      pressedHere(event);
      story.push({ what: "pressed here", event });
    },
    answer: () => {
      const event = waiting.shift();
      if (event === undefined) return;
      const isSent = next() < 0.6;
      if (isSent) sent += 1;
      story.push({ what: "answered", event, isSent });
      wordAnswered(event, isSent);
    },
    screens: () => {
      if (screens.leave === null) screens.leave = hearAnswered((answered) => told.push(answered));
      else {
        screens.leave();
        screens.leave = null;
      }
    },
    hands: () => {
      if (next() < 0.7) return;
      clearing();
      story.push({ what: "changed hands" });
      waiting = [];
      told = [];
    },
  };

  for (let step = 0; step < STEPS; step += 1) {
    pick([happen.press, happen.answer, happen.answer, happen.screens, happen.hands])?.();
    const { answers, last } = toldFrom(story);
    for (const visit of VISITS)
      for (const start of STARTS) {
        const theirs = last(visit, start);
        expect([lastWent(visit, start)?.word, lastWent(visit, start)?.pressedAt]).toEqual([
          theirs?.body,
          theirs?.queued_at,
        ]);
      }
    // With the screens here, each answer has been told, once, in its order; with none, those before they left.
    expect(told).toEqual(screens.leave === null ? answers.slice(0, told.length) : answers);
    expect(marked).toBe(sent);
  }
  screens.leave?.();
  stop();
});
