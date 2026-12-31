// The words a technician sends a client, once the API has answered them: the latest that went, for whatever draws the
// visit, and what became of each, said at the foot whichever page is open. "Sent" is said only of one the API answered it
// sent.

import { say } from "@maneman/ui/say";
import { dotted } from "@maneman/web-kit/kept-whole";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { firstNameOf } from "@rules/lib/names.ts";
import type { EventBody } from "../api.ts";
import { job as copy } from "../content.ts";
import { sameHands } from "../store/db.ts";
import { keptJob } from "../store/jobs.ts";
import { type Answered, hearAnswered, lastWent, onWent, type Went } from "../store/words.ts";

/** How long after its press what became of a word is said without the client's name. */
const SAID_WITHIN_MS = 15_000;

export const isJustPressed = (pressedAt: number): boolean => Date.now() - pressedAt <= SAID_WITHIN_MS;

export function wordsOf({ preset, minutes }: EventBody<"update">): string | null {
  if (minutes === null) return null;
  return preset === "on_the_way" ? copy.tell.onTheWay(minutes) : copy.tell.late(minutes);
}

export const useWent = (jobId: string, startsAt: string): Went | undefined =>
  useSyncExternalStore(
    onWent,
    useCallback(() => lastWent(jobId, startsAt), [jobId, startsAt]),
  );

async function sayBecame({ event, isSent, isFromHere }: Answered): Promise<void> {
  const words = wordsOf(event.body as EventBody<"update">);
  if (words === null) return;
  const became = isSent ? copy.tell.sent(words) : copy.tell.notSent;
  const tone = isSent ? "done" : "failed";
  if (isFromHere && isJustPressed(event.queued_at)) {
    say({ words: became, tone });
    return;
  }
  const theirs = sameHands();
  const client = (await keptJob(event.job_id))?.client;
  if (client === undefined || client === null || !theirs()) return;
  say({ words: dotted(firstNameOf(client.name), became), tone });
}

/** Says what became of each word as it lands: drawn once, over every screen. */
export function useWordsSaid(): void {
  useEffect(
    () =>
      hearAnswered((answered) => {
        // A phone that cannot read whose it was says nothing.
        sayBecame(answered).catch(() => undefined);
      }),
    [],
  );
}
