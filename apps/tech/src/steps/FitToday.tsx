// Fit today on a plain consultation's Closed screen (docs/decisions/0299-fit-today.md): where the client said they are
// going ahead, the kit holds a piece made exactly to their profile and the day has room, the fit is offered, with when it
// would start and how the client pays, and booked with signal once that is asked; the new job's card opens at once. Nothing shows where it
// is not offered, or with no signal to ask. How a booking ended stays while the app is open, as the section and the
// close's Fit row both say it, so a read again after it never undoes what was said.

import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Card } from "@maneman/ui/Card";
import { SectionHead } from "@maneman/ui/SectionHead";
import { useLoad } from "@maneman/ui/useLoad";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, type FitTodayOffer, type Job } from "../api.ts";
import { closeOut, steps } from "../content.ts";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { clock } from "../lib/when.ts";
import { go } from "../route.ts";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./close-out.module.css";

const copy = closeOut.fitToday;

type Read = () => ReturnType<typeof api.fitToday>;

/** Nothing offered, for a close that is no consultation going ahead: nothing is asked. */
const NONE: Read = () =>
  Promise.resolve({ ok: true as const, status: 200, body: { offer: null, refusal: null }, cached: false });

/**
 * The offer's read, one for each job, so the Fit row and this section, read together, share one answer: the second
 * read while the first is on its way takes its answer.
 */
const reads = new Map<string, Read>();
function readOf(jobId: string): Read {
  const known = reads.get(jobId);
  if (known !== undefined) return known;
  let asking: ReturnType<Read> | null = null;
  const read: Read = () => {
    asking ??= api.fitToday(jobId).finally(() => {
      asking = null;
    });
    return asking;
  };
  reads.set(jobId, read);
  return read;
}

/** How a booking at a close ended: booked, booked with its job on its way, or refused for good, and in what words. */
interface Ending {
  readonly kind: "booked" | "soon" | "refused";
  readonly words: string;
}

/** Each close's ending, while the app is open, and who is showing one. */
const endings = new Map<string, Ending>();
const showing = new Set<() => void>();
function end(jobId: string, ending: Ending): void {
  endings.set(jobId, ending);
  for (const tell of showing) tell();
}
function hear(tell: () => void): () => void {
  showing.add(tell);
  return () => showing.delete(tell);
}

/** Fit today at a close: whether its offer has been answered, the offer, and whether a fit is booked or was refused. */
export interface FitTodayAt {
  readonly answered: boolean;
  readonly offer: FitTodayOffer | null;
  /** A fit booked: at this close, or already, as the API says of a client's fit to come. */
  readonly booked: boolean;
  readonly ending: Ending | null;
}

/** How the client pays for the fit booked at the door, as the offer says it: a line for each way, read when drawn. */
function paysLine(paysBy: FitTodayOffer["pays_by"]): string {
  const lines: Readonly<Record<FitTodayOffer["pays_by"], string>> = {
    app: copy.paysApp,
    link: copy.paysLink,
    at_visit: copy.paysAtVisit,
  };
  return lines[paysBy];
}

/** Fit today's state for a consultation the client is going ahead from; nothing asked for any other close. */
export function useFitToday(job: Job, goingAhead: boolean): FitTodayAt {
  const asks = goingAhead && job.type === "consultation" && !job.one_visit;
  const [loaded] = useLoad(asks ? readOf(job.id) : NONE);
  const ending = useSyncExternalStore(hear, () => endings.get(job.id) ?? null);
  const answer = loaded.state === "loaded" ? loaded.value : null;
  const booked = ending?.kind === "booked" || ending?.kind === "soon" || answer?.refusal === "fit_booked";
  return { answered: loaded.state !== "loading", offer: answer?.offer ?? null, booked, ending };
}

/** How a booking the API refused ended: already booked, the day full, or nothing to book now; null to try again. */
function endingOf(answer: { readonly status: number; readonly code: string }): Ending | null {
  if (answer.code === "offline" || answer.status >= 500) return null;
  if (answer.code === "already_booked") return { kind: "booked", words: copy.alreadyBooked };
  return { kind: "refused", words: answer.code === "taken" ? copy.failed.taken : copy.failed.gone };
}

/** How it ended, with the focus moved to it where it ended on this screen, so a reader hears it. */
function Ended({ ending, focus }: { readonly ending: Ending; readonly focus: boolean }) {
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus) said.current?.focus();
  }, [focus]);
  return (
    <div ref={said} tabIndex={-1} className={styles.fitEnded}>
      {ending.kind === "refused" ? (
        <InlineMessage tone="error">{ending.words}</InlineMessage>
      ) : (
        <p className={typeLook("secondary", styles.said)} role="status">
          {ending.words}
        </p>
      )}
    </div>
  );
}

export function FitToday({ job }: { readonly job: Job }) {
  const { noNetwork } = useSession();
  const { offer, ending } = useFitToday(job, true);
  const [ended, setEnded] = useState(false);
  const [asking, setAsking] = useState(false);
  /** Null once it has ended, which takes the question away; or why to try again, which the question says. */
  const book = async () => {
    const answer = await api.bookFitToday(job.id);
    if (answer.ok) {
      const visitId = answer.body.visit_id;
      end(job.id, visitId === null ? { kind: "soon", words: copy.bookedSoon } : { kind: "booked", words: copy.booked });
      if (visitId !== null) go(`/jobs/${visitId}`);
      else setEnded(true);
      return null;
    }
    const ending = endingOf(answer);
    if (ending === null) return answer.code === "offline" ? copy.failed.offline : copy.failed.unknown;
    end(job.id, ending);
    setEnded(true);
    return null;
  };
  if (ending !== null) {
    return (
      <Card as="section" labelledBy="closed-fit-today">
        <SectionHead id="closed-fit-today" title={copy.title} stands="plain" />
        <Ended ending={ending} focus={ended} />
      </Card>
    );
  }
  if (offer === null) return null;
  const offered = (
    <>
      <p className={typeLook("secondary", styles.fitLine)}>
        {copy.line(offer.stock_name, keptWhole(clock(offer.starts_at)))}
      </p>
      <p className={typeLook("secondary", styles.fitPays)}>{paysLine(offer.pays_by)}</p>
    </>
  );
  return (
    <Card as="section" labelledBy="closed-fit-today">
      <SectionHead id="closed-fit-today" title={copy.title} stands="plain" />
      {offered}
      <Button
        variant="secondary"
        size="action"
        disabled={noNetwork}
        onClick={() => {
          setAsking(true);
        }}
      >
        {copy.action}
      </Button>
      {asking && (
        <ConfirmSheet
          act="fit-today.book"
          title={`${copy.title}?`}
          body={offered}
          yes={copy.action}
          sending={copy.booking}
          no={steps.cancel}
          ready={!noNetwork}
          onYes={book}
          onNo={() => {
            setAsking(false);
          }}
        />
      )}
    </Card>
  );
}
