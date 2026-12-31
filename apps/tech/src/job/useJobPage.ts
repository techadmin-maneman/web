// What the job's page and the door are drawn from: the visit, read again as Today's day is, and the phone's own writes.
// It stands still beneath its own sheet and a Safety sheet (../lib/still.ts); its own hears that the visit has changed.

import { useRef, useState } from "react";
import type { Job } from "../api.ts";
import { closed, done } from "../lib/progress.ts";
import { useSos } from "../lib/sos.ts";
import { type OnSheet, useStill } from "../lib/still.ts";
import { type KeptLoad, useJob } from "../lib/useDay.ts";
import { signatureOf, useOutbox } from "../lib/useOutbox.ts";
import { useRefreshTick } from "../lib/useRefreshTick.ts";
import { useSession } from "../session.ts";
import type { Queued } from "../store/outbox.ts";

interface Read {
  readonly loaded: KeptLoad<Job>;
  readonly queued: readonly Queued[];
}

/** What a visit has become since a sheet opened on it; once it is begun or checked in, its client is sent no word. */
type Change = "changed" | "begun";

export interface SheetNews {
  readonly change: Change | null;
  /** Whether the visit as drawn is begun or checked in, on its way from the phone included: no word is offered. */
  readonly isBegun: boolean;
  readonly events: readonly Queued[];
  readonly offline: boolean;
  readonly onSheet: OnSheet;
  /** Reads the visit again, what is known of it standing meanwhile. */
  readonly readAgain: () => void;
}

/** Whether `next` leaves the page as it was: only an answer that the visit is not theirs takes a card off it. */
const leaves = (was: KeptLoad<Job>, next: KeptLoad<Job>): boolean =>
  next.state === "failed" && !next.gone && was.state === "loaded";

const isStopped = ({ queued }: Read, id: string): boolean =>
  queued.some((event) => event.job_id === id && event.state === "superseded");

/** `newest` is loaded, or failed as gone: a read that failed any other way is not heard. */
function changeOf(drawn: Read, newest: Read): Change | null {
  if (drawn.loaded.state !== "loaded") return null;
  if (newest.loaded.state !== "loaded") return "changed";
  const { value: was } = drawn.loaded;
  const { value: job } = newest.loaded;
  // The page draws a visit called off as any other, and the API answers as if a word to its client had gone.
  const isOff = job.status === "cancelled" || job.status === "terminated";
  const isStoppedSince = isStopped(newest, job.id) && !isStopped(drawn, job.id);
  if (isOff || job.starts_at !== was.starts_at || closed(job, newest.queued) || isStoppedSince) return "changed";
  const sent = done(job, newest.queued);
  return sent.has("check_in") || sent.has("start") ? "begun" : null;
}

const UNREAD: Read = { loaded: { state: "loading" }, queued: [] };

export function useJobPage(id: string) {
  const waiting = useOutbox();
  const { offline } = useSession();
  const [asked, setAsked] = useState(0);
  const [answer, retry] = useJob(id, `${signatureOf(waiting)} ${String(useRefreshTick())} ${String(asked)}`);
  const last = useRef({ id, answer });
  if (last.current.id !== id || !leaves(last.current.answer, answer)) last.current = { id, answer };
  const newest: Read = { loaded: last.current.answer, queued: waiting.events };

  const [hasSheet, onSheet] = useState(false);
  const isCovered = useSos().sheets > 0 || hasSheet;
  const drawn = useStill(newest, UNREAD, hasSheet);

  // Said once, it is not unsaid while the sheet is open, whatever is read after.
  const [heard, setHeard] = useState<Change | null>(null);
  const now = heard === "changed" ? heard : (changeOf(drawn, newest) ?? heard);
  const change = hasSheet ? now : null;
  if (change !== heard) setHeard(change);
  const news = useStill({ change, events: waiting.events, offline }, { change: null, events: [], offline });

  const readAgain = () => {
    setAsked((was) => was + 1);
  };
  const sheets: SheetNews = { ...news, isBegun: changeOf(drawn, drawn) === "begun", onSheet, readAgain };
  return { drawn, newest, retry, isCovered, sheets };
}

export type JobPage = ReturnType<typeof useJobPage>;
