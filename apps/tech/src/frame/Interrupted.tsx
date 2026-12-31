// A job ops cancelled, or gave to another technician, while the phone held it (docs/decisions/0246-closed-and-sent-back.md):
// said once, in a sheet over whatever screen is showing: whose visit, with a call to ops beside the way back to Today,
// which alone closes it. It waits while a Safety sheet is open (./Safety.tsx) and gives way to one that opens, since
// nothing stands over an SOS. The strip above every screen (./Banners.tsx) goes on saying it, and
// Pending uploads keeps what was recorded (docs/decisions/0246-closed-and-sent-back.md, decision 8).

import { GLYPHS } from "@maneman/brand/icons";

import { Button, ButtonLink } from "@maneman/ui/Button";
import { Icon } from "@maneman/ui/Icon";
import { Sheet, SheetPanel } from "@maneman/ui/Sheet";
import { OPS_NUMBER } from "@maneman/web-kit/whatsapp";
import { useLoad, type Loaded } from "@maneman/ui/useLoad";
import { useId, useRef, useState } from "react";
import { api, type Alert, type Alerts } from "../api.ts";
import { interrupted as copy, ops } from "../content.ts";
import { jobLabel } from "../lib/kind.ts";
import { useFocusAfter } from "../lib/after-sheet.ts";
import { useSos } from "../lib/sos.ts";
import { useHeldJobs } from "../lib/useDay.ts";
import { useOutbox } from "../lib/useOutbox.ts";
import { todayInIndia } from "../lib/when.ts";
import { go } from "../route.ts";
import type { Queued } from "../store/outbox.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./frame.module.css";

/** The jobs already said, for as long as the app is open: Back to Today closes the sheet for that job. */
const said = new Set<string>();

/** A write the API answered with the job cancelled, given to someone else, by whom, or closed. */
const interruption = (event: Queued): boolean =>
  event.state === "superseded" &&
  (event.fields.includes("status") || event.moved !== null || event.note === "already_closed");

/** Whose visit it was: the client by name where the phone knows it, else the job by its time and kind. */
interface Whose {
  readonly name: string | null;
  readonly job: string;
}

/** The sheet's title: whom a job went to, or that it was closed or cancelled. */
function titleOf(event: Queued, whose: Whose): string {
  const { name, job } = whose;
  const to = event.moved?.technician ?? null;
  if (to !== null) return name === null ? copy.moved(job, to) : copy.movedOf(name, to);
  if (event.note === "already_closed") return name === null ? copy.closed(job) : copy.closedOf(name);
  return name === null ? copy.cancelled(job) : copy.cancelledOf(name);
}

/**
 * A job of today's the API says was called off or given to another, from an alert not yet read: a push read with the
 * app open (docs/decisions/0250-guides-and-alerts.md).
 */
function alertedOf(loaded: Loaded<Alerts>, today: string): Alert | undefined {
  if (loaded.state !== "loaded") return undefined;
  const changes = new Set(["job_cancelled", "job_reassigned"]);
  return loaded.value.alerts.find(
    (alert) =>
      !alert.read &&
      changes.has(alert.kind) &&
      alert.date === today &&
      alert.job_id !== null &&
      !said.has(alert.job_id),
  );
}

function alertTitle(alert: Alert, whose: Whose): string {
  const { name, job } = whose;
  if (alert.kind === "job_reassigned") return name === null ? copy.reassigned(job) : copy.reassignedOf(name);
  return name === null ? copy.cancelled(job) : copy.cancelledOf(name);
}

/** What the sheet says, and of which job: a refused write's, or else an alert's. */
function shownOf(
  event: Queued | undefined,
  alerted: Alert | undefined,
  held: ReturnType<typeof useHeldJobs>,
): { jobId: string; title: string } | null {
  if (event !== undefined) {
    const kept = held.get(event.job_id);
    const whose = { name: kept?.client ?? null, job: jobLabel(kept, event.starts_at) };
    return { jobId: event.job_id, title: titleOf(event, whose) };
  }
  const jobId = alerted?.job_id ?? null;
  if (alerted === undefined || jobId === null) return null;
  const kept = held.get(jobId);
  const whose = { name: alerted.client_name ?? kept?.client ?? null, job: jobLabel(kept, alerted.starts_at ?? "") };
  return { jobId, title: alertTitle(alerted, whose) };
}

const nothing = () => undefined;

function Said({ title, onToday }: { readonly title: string; readonly onToday: () => void }) {
  const titleId = useId();
  useFocusAfter();
  return (
    <Sheet labelledBy={titleId} held outsideTapCloses={false} onClose={nothing}>
      <SheetPanel whole>
        <h2 className={typeLook("section", styles.asked)} id={titleId}>
          {title}
        </h2>
        <div className={styles.reach}>
          <ButtonLink variant="secondary" size="action" href={`tel:+${OPS_NUMBER}`}>
            <Icon d={GLYPHS.phone} size="sm" />
            <span>{ops.call}</span>
          </ButtonLink>
          <Button variant="primary" size="action" onClick={onToday}>
            {copy.today}
          </Button>
        </div>
      </SheetPanel>
    </Sheet>
  );
}

export function Interrupted() {
  const waiting = useOutbox();
  const now = useHeldJobs(waiting);
  // Whose a visit was, for this sheet alone: once it is another's the phone holds its client no more.
  const known = useRef(new Map(now));
  for (const [id, job] of now) if (job.client !== null || !known.current.has(id)) known.current.set(id, job);
  const held = known.current;
  const [alerts] = useLoad(api.alerts);
  const [, setSaid] = useState(0);
  const { sheets } = useSos();
  const event = waiting.events.find((one) => interruption(one) && !said.has(one.job_id));
  const alerted = event === undefined ? alertedOf(alerts, todayInIndia()) : undefined;
  const shown = shownOf(event, alerted, held);
  if (shown === null || sheets > 0) return null;

  const { jobId, title } = shown;
  return (
    // By its job, so a second press on one never answers the next.
    <Said
      key={jobId}
      title={title}
      onToday={() => {
        said.add(jobId);
        setSaid(said.size);
        go("/");
      }}
    />
  );
}
