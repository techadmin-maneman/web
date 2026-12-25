// Whether the phone's work has reached us, at the head of a screen in the new look: synced, how much is still to
// upload, or offline with how much is saved on the phone. It says nothing where the phone cannot be read.

import { GLYPHS } from "@maneman/brand/icons";
import { Icon } from "@maneman/ui/Icon";
import { classes } from "@maneman/ui/classes";
import { today as copy } from "../content.ts";
import { isSetWrite, photoSets } from "../lib/sets.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./light.module.css";

/**
 * How much of the phone's work has not reached us: each photo set not sent, and each other write waiting or stopped by
 * the API, superseded or refused; and how many of the writes the API stopped. A set's own write is the set, so it is
 * counted once. A write it answered as too early is neither, as the queue leaves it out (../store/replay.ts): it is
 * tried again when its time comes. Every job's, or the one named.
 */
export function useUnsent(jobId?: string): { readonly unsent: number; readonly stopped: number } {
  const waiting = useOutbox();
  const counted = (one: { readonly job_id: string }) => jobId === undefined || one.job_id === jobId;
  const events = waiting.events.filter(counted);
  const writes = events.filter((event) => event.state !== "early");
  const stopped = writes.filter((event) => event.state === "superseded" || event.state === "refused").length;
  const actions = writes.filter((event) => !isSetWrite(event)).length;
  return { unsent: actions + photoSets(waiting.frames.filter(counted), events).length, stopped };
}

/** The label's words: of every job's work, or the one named's; never that any is saved once the phone stopped saving. */
export function useSyncWords(jobId?: string): string {
  const { offline } = useSession();
  const { lost } = useOutbox();
  const { unsent, stopped } = useUnsent(jobId);
  if (stopped > 0) return copy.sync.stopped(stopped);
  if (offline && !lost) return copy.sync.offline(unsent);
  return unsent > 0 ? copy.sync.sending(unsent) : copy.sync.synced;
}

/** `wraps`: beside the bell, the words wrap rather than push the bell off a narrow screen. */
export function SyncLabel({ wraps = false }: { readonly wraps?: boolean }) {
  const { offline } = useSession();
  const { lost } = useOutbox();
  const { stopped } = useUnsent();
  const words = useSyncWords();
  if (lost) return null;
  return (
    <p
      className={classes(typeLook("secondary", styles.sync), wraps && styles.wraps, stopped > 0 && styles.stopped)}
      role="status"
    >
      <Icon d={offline ? GLYPHS.cloudOff : GLYPHS.cloud} size="sm" />
      <span>{words}</span>
    </p>
  );
}
