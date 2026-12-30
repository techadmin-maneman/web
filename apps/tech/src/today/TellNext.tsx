// Telling the next job's client something from Today: the job's own sheet of words (../job/TellClient.tsx), which stays with
// the client it was opened for whatever the list does, and says why where a word cannot go; then, at the foot, what became
// of the word. "Sent" is said, and marked, only of one the API answered it sent.

import { say } from "@maneman/ui/say";
import { useState } from "react";
import type { EventBody, Job } from "../api.ts";
import { job as jobCopy, today as copy } from "../content.ts";
import { MessageSheet, type OnSent, type Sent } from "../job/index.ts";
import { useFocusAfter } from "../lib/after-sheet.ts";
import type { RowState } from "../lib/progress.ts";
import { isSetWrite } from "../lib/sets.ts";
import type { useDay } from "../lib/useDay.ts";
import { useSession } from "../session.ts";
import { events as queuedNow, type Queued, replay, wordSent } from "../store/outbox.ts";

/** The visit whose client is being told, and when it was to start as Message was pressed. */
export interface Telling {
  readonly job: Job;
  readonly who: string;
  readonly startsAt: string;
}

/** What Today knows of the visit now. */
interface Known {
  readonly day: ReturnType<typeof useDay>[0];
  readonly states: ReadonlyMap<string, RowState | null>;
}

/** Whether a list the API has just given still has the visit theirs, at that time and to do. */
function hasChanged({ job, startsAt }: Telling, { day, states }: Known): boolean {
  if (day.state !== "loaded" || day.fromPhone) return false;
  const row = day.value.find((each) => each.id === job.id);
  return row?.starts_at !== startsAt || states.get(job.id) === "closed";
}

/**
 * Whether the API has said the visit is not as it was, at any time since Message was pressed on it: the phone's own list,
 * read once the signal goes, may still have it so. `newest` is the list as last read, not as held beneath a Safety sheet.
 */
export function useChanged(telling: Telling | null, newest: Known): boolean {
  const [changed, setChanged] = useState<Telling | null>(null);
  if (telling !== null && changed !== telling && hasChanged(telling, newest)) setChanged(telling);
  return telling !== null && changed === telling;
}

/** Why no word can go now: the queue keeps one a visit, and holds all behind a step that was stopped. */
function whyNot(jobId: string, events: readonly Queued[], isOffline: boolean): string | null {
  const theirs = events.filter((event) => event.job_id === jobId);
  if (theirs.some((event) => event.state === "refused" || event.state === "superseded")) return jobCopy.tell.unsent;
  if (!theirs.some((event) => event.kind === "update" && event.state === "waiting")) return null;
  return isOffline ? copy.offline.bar : jobCopy.tell.unsent;
}

/** How long what became of a word is waited for: the line names no client, so it is not said later. */
const SAID_WITHIN_MS = 15_000;

/**
 * What became of the word in the queue's next round; null for one still to go, or stopped, which other lines say. Its
 * first try alone: one sent again after its answer was lost is answered as not sent, though the client was told.
 */
async function roundOf(word: Queued, isOffline: boolean): Promise<"sent" | "not-sent" | "no-signal" | null> {
  const { stopped } = await replay();
  const left = await queuedNow();
  if (left.some((event) => event.id === word.id)) {
    // A photograph that would not go up ends a round as no signal does, and holds the words after it.
    const isBehindASet = left.some((event) => event.job_id === word.job_id && isSetWrite(event));
    return stopped === "offline" && (isOffline || !isBehindASet) ? "no-signal" : null;
  }
  const went = wordSent(word.id);
  if (went === undefined) return null;
  return went ? "sent" : "not-sent";
}

/** The words of what the queue holds: another window's, where one was waiting there as this one was pressed. */
function wordsOf(word: Queued): string | null {
  const { preset, minutes } = word.body as EventBody<"update">;
  if (minutes === null) return null;
  return preset === "on_the_way" ? jobCopy.tell.onTheWay(minutes) : jobCopy.tell.late(minutes);
}

async function sayWhatBecame(word: Queued, words: string, isOffline: boolean, onWent: () => void): Promise<void> {
  const pressed = Date.now();
  const became = await roundOf(word, isOffline).catch(() => null);
  if (became === "sent") onWent();
  if (became === null || Date.now() - pressed > SAID_WITHIN_MS) return;
  if (became === "sent") say({ words: jobCopy.tell.sent(words) });
  else if (became === "no-signal") say({ words: copy.offline.bar });
  else say({ words: jobCopy.tell.notSent, tone: "failed" });
}

export function TellNext(props: {
  readonly telling: Telling;
  readonly isChanged: boolean;
  readonly events: readonly Queued[];
  readonly sent: Sent;
  /** A word the API sent, to be marked on its button. */
  readonly onWent: (preset: keyof Sent, words: string) => void;
  readonly onClose: () => void;
}) {
  const { telling, onWent, onClose } = props;
  const { offline } = useSession();
  useFocusAfter();
  const kept: OnSent = (preset, words, word) => {
    onClose();
    if (wordsOf(word) !== words) {
      say({ words: jobCopy.tell.unsent, tone: "failed" });
      return;
    }
    void sayWhatBecame(word, words, offline, () => {
      onWent(preset, words);
    });
  };
  return (
    <MessageSheet
      job={telling.job}
      who={telling.who}
      sent={props.sent}
      whyNot={props.isChanged ? jobCopy.changed.title : whyNot(telling.job.id, props.events, offline)}
      onSent={kept}
      onClose={onClose}
    />
  );
}
