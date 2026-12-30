// Telling a visit's client something, from Today or from the job: the sheet of words (./MessageSheet.tsx), which stays with
// the client it was opened for whatever is read since, and says why where a word cannot go; then, at the foot, what became
// of the word. "Sent" is said, and marked, only of one the API answered it sent.

import { say } from "@maneman/ui/say";
import type { EventBody, Job } from "../api.ts";
import { job as jobCopy, today as copy } from "../content.ts";
import { useFocusAfter } from "../lib/after-sheet.ts";
import type { RowState } from "../lib/progress.ts";
import { isSetWrite } from "../lib/sets.ts";
import type { useDay } from "../lib/useDay.ts";
import { events as queuedNow, type Queued, replay, wordSent } from "../store/outbox.ts";
import { keepTold, neverWent, pressedLately, toldOf } from "../store/told.ts";
import { MessageSheet, type OnSent, type Sent } from "./MessageSheet.tsx";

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

/** Why no word can go now: the queue keeps one a visit, and holds all behind a step that was stopped. */
function whyNot(jobId: string, events: readonly Queued[], isOffline: boolean): string | null {
  const theirs = events.filter((event) => event.job_id === jobId);
  if (theirs.some((event) => event.state === "refused" || event.state === "superseded")) return jobCopy.tell.unsent;
  if (!theirs.some((event) => event.kind === "update" && event.state === "waiting")) return null;
  return isOffline ? copy.offline.bar : jobCopy.tell.unsent;
}

/** How long what became of a word is waited for: the line names no client, so it is not said later. */
const SAID_WITHIN_MS = 15_000;

/** When a word was pressed, whether the same may have gone just before, and whether the phone had no signal then. */
interface Press {
  readonly pressed: number;
  readonly isAgain: boolean;
  readonly isOffline: boolean;
}

/**
 * What became of the word in the queue's next round; null for one still to go, or stopped, which other lines say. Its
 * first try alone: one sent again after its answer was lost is answered as not sent, though the client was told.
 */
async function roundOf(
  word: Queued,
  { pressed, isAgain, isOffline }: Press,
): Promise<"sent" | "not-sent" | "no-signal" | null> {
  const { stopped, notUp } = await replay();
  const left = await queuedNow();
  if (left.some((event) => event.id === word.id)) {
    // A photograph that would not go up holds its own visit's words, and no other's.
    const isBehindASet = left.some((event) => event.job_id === word.job_id && isSetWrite(event));
    return stopped === "offline" && (notUp !== true || (isOffline && isBehindASet)) ? "no-signal" : null;
  }
  const went = wordSent(word.id);
  if (went === undefined) return null;
  if (went) return "sent";
  // One another window had queued may have told the client on that window's try, as may one pressed here just before.
  return isAgain || word.queued_at < pressed ? null : "not-sent";
}

/** The words of what the queue holds: another window's, where one was waiting there as this one was pressed. */
function wordsOf(word: Queued): string | null {
  const { preset, minutes } = word.body as EventBody<"update">;
  if (minutes === null) return null;
  return preset === "on_the_way" ? jobCopy.tell.onTheWay(minutes) : jobCopy.tell.late(minutes);
}

async function sayWhatBecame(word: Queued, words: string, press: Press, onWent: () => void): Promise<void> {
  const became = await roundOf(word, press).catch(() => null);
  if (became === "sent") onWent();
  if (became === "not-sent") neverWent(word.job_id, words);
  if (became === null || Date.now() - press.pressed > SAID_WITHIN_MS) return;
  if (became === "sent") say({ words: jobCopy.tell.sent(words) });
  else if (became === "no-signal") say({ words: copy.offline.bar });
  else say({ words: jobCopy.tell.notSent, tone: "failed" });
}

export function TellNext(props: {
  readonly telling: Pick<Telling, "job" | "who">;
  readonly isChanged: boolean;
  readonly events: readonly Queued[];
  readonly offline: boolean;
  readonly sent: Sent;
  /** A word the API sent, to be marked on its button. */
  readonly onWent: (preset: keyof Sent, words: string) => void;
  readonly onClose: () => void;
}) {
  const { telling, offline, onWent, onClose } = props;
  useFocusAfter();
  const kept: OnSent = (preset, words, word, pressed) => {
    onClose();
    if (wordsOf(word) !== words) {
      say({ words: jobCopy.tell.unsent, tone: "failed" });
      return;
    }
    const isAgain = pressedLately(telling.job.id, words);
    void sayWhatBecame(word, words, { pressed, isAgain, isOffline: offline }, () => {
      keepTold(telling.job.id, preset, words);
      onWent(preset, words);
    });
  };
  return (
    <MessageSheet
      job={telling.job}
      who={telling.who}
      sent={{ ...toldOf(telling.job.id), ...props.sent }}
      whyNot={props.isChanged ? jobCopy.changed.title : whyNot(telling.job.id, props.events, offline)}
      onSent={kept}
      onClose={onClose}
    />
  );
}
