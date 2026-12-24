// What a technician must know whatever screen they are on: that the phone has no signal, that it has no room left for
// what they do or has stopped keeping it, and that a job's work stopped reaching us, as when ops moved the job under
// the phone or the API refused a step.

import { GLYPHS } from "@maneman/brand/icons";
import { Button, buttonLook } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { Link } from "@maneman/ui/router";
import { formLine } from "@maneman/web-kit/kept-whole";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { broken, changed as copy, storage, today as todayCopy, unsaved, whatStopped } from "../content.ts";
import { jobLabel } from "../lib/kind.ts";
import { useHeldJobs } from "../lib/useDay.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { isStorageFull, onStorageFull } from "../store/db.ts";
import { isStoreSilent, onStoreSilent } from "../store/failing.ts";
import type { HeldJob } from "../store/jobs.ts";
import { account, type JobAccount } from "../store/outbox.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./banner.module.css";
import light from "./light.module.css";
import { apiDate } from "../lib/when.ts";

/** Whether the phone has just refused a write for want of room (../store/db.ts), as it changes. */
function useStorageFull(): boolean {
  const [full, setFull] = useState(isStorageFull);
  useEffect(() => onStorageFull(setFull), []);
  return full;
}

/** How many of the camera's own lines for a full phone are drawn, and who wants to know when that changes. */
let saidOnCamera = 0;
const hearers = new Set<() => void>();
const hearCamera = (hear: () => void) => {
  hearers.add(hear);
  return () => {
    hearers.delete(hear);
  };
};

/**
 * The phone has no room for what the technician does: the prototype's red line, above whichever screen is showing,
 * unless the camera is saying it in its own words under its head.
 */
export function StorageFull() {
  const full = useStorageFull();
  const camera = useSyncExternalStore(hearCamera, () => saidOnCamera > 0);
  if (!full || camera) return null;
  return (
    <p className={typeLook("secondary", light.full)} data-ground="card" role="alert">
      {storage.bar}
    </p>
  );
}

/** The camera's line for a full phone, under its head and in its words; the frame's line stands aside while it shows. */
export function CameraStorageFull({ className }: { readonly className: string | undefined }) {
  useLayoutEffect(() => {
    saidOnCamera += 1;
    for (const hear of hearers) hear();
    return () => {
      saidOnCamera -= 1;
      for (const hear of hearers) hear();
    };
  }, []);
  return (
    <p className={className} role="alert">
      {storage.camera}
    </p>
  );
}

/** The phone's own store has stopped answering, so nothing done now would be kept until the app is loaded again. */
export function Unsaved() {
  const silent = useSyncExternalStore(onStoreSilent, isStoreSilent);
  if (!silent) return null;
  return (
    <div className={styles.stopped} data-ground="ink" role="alert">
      <p className={typeLook("body", styles.stoppedLine)}>{formLine(unsaved.line)}</p>
      <Button
        variant="outlineOnInk"
        size="small"
        onClick={() => {
          window.location.reload();
        }}
      >
        {broken.reload}
      </Button>
    </div>
  );
}

/**
 * No signal, and the work is kept: the prototype's navy line at the top of every screen, the camera's too. Where the
 * phone is full or has stopped saving, it says no signal alone.
 */
export function NoSignal() {
  const { lost } = useOutbox();
  const full = useStorageFull();
  return (
    <p className={typeLook("secondary", light.noSignal)} data-ground="card" role="status">
      <Icon d={GLYPHS.cloudOff} size="sm" />
      <span>{lost || full ? todayCopy.offline.title : todayCopy.offline.bar}</span>
    </p>
  );
}

type StoppedJob = NonNullable<JobAccount["stopped"]>;

/** "4 pm consultation · Gurgaon: Ops moved this job to 9 am tomorrow.", from what the phone holds of the job. */
function stoppedLine(stopped: StoppedJob, held: HeldJob | undefined): string {
  const what = whatStopped(stopped, apiDate(), held?.starts_at ?? null);
  return copy.line(jobLabel(held, stopped.startsAt), what);
}

/** Each job whose queue has stopped, by its time, kind and area, with what stopped it. */
export function Stopped() {
  const waiting = useOutbox();
  const held = useHeldJobs(waiting);
  const stopped = account(waiting.events).flatMap((line) =>
    line.stopped === null ? [] : [{ ...line.stopped, job: line.job_id }],
  );
  if (stopped.length === 0) return null;

  return (
    <div className={styles.stopped} data-ground="ink" role="alert">
      {stopped.map((each) => (
        <p className={typeLook("body", styles.stoppedLine)} key={each.job}>
          {stoppedLine(each, held.get(each.job))}
        </p>
      ))}
      <Link to="/waiting" className={buttonLook({ variant: "outlineOnInk", size: "small", className: styles.open })}>
        {copy.open}
      </Link>
    </div>
  );
}
