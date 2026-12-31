// Telling a visit's client something, from Today or from the job: the sheet of words (./MessageSheet.tsx), which stays with
// the client it was opened for whatever is read since, and says why where a word cannot go; then, at the foot, that a word
// is kept for want of signal. What became of one that landed is said by ./words.ts.

import { say } from "@maneman/ui/say";
import type { Job } from "../api.ts";
import { job as jobCopy, today as copy } from "../content.ts";
import { useFocusAfter } from "../lib/after-sheet.ts";
import type { RowState } from "../lib/progress.ts";
import { isSetWrite } from "../lib/sets.ts";
import type { useDay } from "../lib/useDay.ts";
import { events as queuedNow, type Queued, replay } from "../store/outbox.ts";
import { MessageSheet } from "./MessageSheet.tsx";
import { isJustPressed } from "./words.ts";

/** The visit whose client is being told, and when it was to start as Message was pressed. */
export interface Telling {
  readonly job: Job;
  readonly who: string;
  readonly startsAt: string;
  /** Whether a list has said since that it is not as it was. */
  readonly isChanged: boolean;
}

/** What Today knows of the visit now. */
interface Known {
  readonly day: ReturnType<typeof useDay>[0];
  readonly states: ReadonlyMap<string, RowState | null>;
}

/**
 * Whether a list no longer has the visit theirs, at that time and to do. The phone's own counts too: it is the API's last
 * answer, and may be all that is left of one that came while a later read was out.
 */
function hasChanged({ job, startsAt }: Telling, { day, states }: Known): boolean {
  if (day.state !== "loaded") return false;
  const row = day.value.find((each) => each.id === job.id);
  return row?.starts_at !== startsAt || states.get(job.id) === "closed";
}

/**
 * `telling` once `newest` is heard: changed from when a list first says the visit is not as it was, whatever is read
 * after, or not read. `newest` is as last read, not as held beneath a Safety sheet.
 */
export const heard = (telling: Telling | null, newest: Known): Telling | null =>
  telling === null || telling.isChanged || !hasChanged(telling, newest) ? telling : { ...telling, isChanged: true };

/** Whether a step of the visit was stopped, which holds all behind it, and what the sheet says over its words. */
function heldBy(jobId: string, events: readonly Queued[], isOffline: boolean) {
  const theirs = events.filter((event) => event.job_id === jobId);
  const isStopped = theirs.some((event) => event.state === "refused" || event.state === "superseded");
  const isWaiting = theirs.some((event) => event.kind === "update" && event.state === "waiting");
  if (isStopped) return { isStopped, isWaiting, whyNot: jobCopy.tell.unsent };
  return { isStopped, isWaiting, whyNot: isWaiting && isOffline ? copy.offline.bar : null };
}

/** Whether the word is still on the phone after a round, for want of signal. */
async function hasNoSignal(word: Queued, isOffline: boolean): Promise<boolean> {
  const { stopped, notUp } = await replay();
  const left = await queuedNow();
  if (stopped !== "offline" || !left.some((event) => event.id === word.id)) return false;
  // A photograph that would not go up holds its own visit's words, and no other's.
  const isBehindASet = left.some((event) => event.job_id === word.job_id && isSetWrite(event));
  return notUp !== true || (isOffline && isBehindASet);
}

export function TellNext(props: {
  readonly telling: Pick<Telling, "job" | "who" | "startsAt">;
  readonly isChanged: boolean;
  readonly events: readonly Queued[];
  readonly offline: boolean;
  readonly onClose: () => void;
}) {
  const { telling, offline, onClose } = props;
  useFocusAfter();
  const kept = (word: Queued) => {
    onClose();
    void hasNoSignal(word, offline)
      .catch(() => false)
      .then((isNoSignal) => {
        if (isNoSignal && isJustPressed(word.queued_at)) say({ words: copy.offline.bar });
      });
  };
  return (
    <MessageSheet
      job={telling.job}
      who={telling.who}
      startsAt={telling.startsAt}
      isChanged={props.isChanged}
      {...heldBy(telling.job.id, props.events, offline)}
      onKept={kept}
      onClose={onClose}
    />
  );
}
