// The Safety sheet, from the shield in a visit's header (docs/prompts/tech-redesign.md, "Safety"; docs/decisions/0248-
// safety.md): that ops can see the technician's location until the visit closes, while it is under way; the SOS held
// for three seconds, which alerts ops and shares where they are; and ops' line and 112. Once sent it says when, and
// "I'm safe" tells ops so; the SOS can be raised again after it, and the sheet starts afresh once ops have handled it.
// The sheet can be closed at any time, as the SOS goes too, and the SOS held again at any time. One that is slow to go
// opens the sheet again, and one that fails opens it at once, over whatever screen or panel is showing; from then only
// its cross closes it, as that is the technician saying they know. Where the SOS stands is the app's to know
// (../lib/sos.ts).

import { GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { HoldButton } from "@maneman/ui/HoldButton";
import { Icon } from "@maneman/ui/Icon";
import { IconButton } from "@maneman/ui/IconButton";
import { Sheet } from "@maneman/ui/Sheet";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { OPS_NUMBER } from "@maneman/web-kit/whatsapp";
import { useCallback, useEffect, useId, useLayoutEffect, useState } from "react";
import { ops, safety as copy } from "../content.ts";
import { buzz } from "../lib/haptics.ts";
import { checkedIn, closed } from "../lib/progress.ts";
import {
  backInFront,
  onNewScreen,
  putAway,
  raiseSos,
  readSos,
  saySafe,
  sheetDrawn,
  signedInSos,
  unsentAtSignIn,
  useSos,
} from "../lib/sos.ts";
import { signatureOf, useOutbox } from "../lib/useOutbox.ts";
import { clock, stamp } from "../lib/when.ts";
import { keptJob } from "../store/jobs.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./safety.module.css";

/**
 * Whether the phone is sharing where it is: the visit checked in and not closed, by what landed or is on its way. Read
 * as the sheet opens, and again as the outbox changes.
 */
function useSharing(jobId: string | null): boolean {
  const waiting = useOutbox();
  const read = useCallback(() => (jobId === null ? Promise.resolve(null) : keptJob(jobId).catch(() => null)), [jobId]);
  const job = valueOr(useAsync(read, signatureOf(waiting))[0], null);
  return job !== null && checkedIn(job, waiting.events) && !closed(job, waiting.events);
}

/** The SOS sent: when, and "I'm safe" until they say it, with a word where that did not reach ops. Signed out, only when. */
function Sent({
  sent,
  safeFailed,
  signedOut,
}: {
  readonly sent: { readonly at: string; readonly safe: boolean };
  readonly safeFailed: boolean;
  readonly signedOut: boolean;
}) {
  return (
    <>
      {/* As the prototype draws it: when, and what happens now, in a box ruled in the error's red. */}
      <div className={styles.sent} role="status">
        <p className={typeLook("card", styles.sentAt)}>{copy.sent(clock(sent.at))}</p>
        <p className={typeLook("secondary", styles.sentBody)}>{sent.safe ? copy.safeSaid : copy.sentBody}</p>
      </div>
      {!sent.safe && !signedOut && (
        <Button variant="secondary" size="action" onClick={() => void saySafe()}>
          {copy.safe}
        </Button>
      )}
      {!sent.safe && safeFailed && (
        <p className={typeLook("secondary", styles.failedLine)} role="alert">
          {copy.safeFailed}
        </p>
      )}
    </>
  );
}

/** The SOS that did not go: when it was tried, and what to do now. */
function NotSent({ at }: { readonly at: string }) {
  return (
    <div className={styles.failed} role="alert">
      <p className={typeLook("card", styles.failedLine)}>{copy.notSent(stamp(at))}</p>
      <p className={typeLook("secondary", styles.failedLine)}>{copy.failed}</p>
    </div>
  );
}

/** The SOS to hold, and that it is on its way or did not go. Signed out it cannot go, and the calls alone are left. */
function Raise({ jobId, signedOut }: { readonly jobId: string | null; readonly signedOut: boolean }) {
  const holdId = useId();
  const { sos, sending } = useSos();
  return (
    <>
      {!signedOut && (
        <>
          <HoldButton
            className={styles.sos}
            sub={copy.sosSub}
            holdingLabel={copy.keepHolding}
            describedBy={holdId}
            busy={sending}
            onTick={() => {
              buzz();
            }}
            onHeld={() => void raiseSos(jobId)}
          >
            {copy.sos}
          </HoldButton>
          {/* The prototype draws no line: how to hold it is told to a screen reader alone. */}
          <VisuallyHidden id={holdId}>{copy.hold}</VisuallyHidden>
        </>
      )}
      {sending && (
        <p className={typeLook("secondary", styles.sending)} role="status">
          {copy.sending}
        </p>
      )}
      {sos.state === "failed" && <NotSent at={sos.at} />}
    </>
  );
}

function SafetySheet({
  jobId,
  signedOut = false,
  onClose,
}: {
  readonly jobId: string | null;
  readonly signedOut?: boolean;
  readonly onClose: () => void;
}) {
  const sharing = useSharing(jobId);
  const { sos, safeFailed } = useSos();
  useLayoutEffect(sheetDrawn, []);
  const sent = sos.state === "sent" ? sos : null;
  return (
    <Sheet
      title={copy.title}
      closeLabel={copy.close}
      crossOnly={sos.state === "failed"}
      foot={
        <div className={styles.calls}>
          <ButtonLink variant="secondary" size="action" href={`tel:+${OPS_NUMBER}`}>
            <Icon d={GLYPHS.phone} size="sm" />
            <span>{ops.call}</span>
          </ButtonLink>
          <ButtonLink variant="secondary" size="action" href="tel:112">
            <Icon d={GLYPHS.phone} size="sm" />
            <span>{copy.call112}</span>
          </ButtonLink>
        </div>
      }
      onClose={() => {
        putAway();
        onClose();
      }}
    >
      {/* A message with no room above the sheet stands over its head, never over the SOS. */}
      <div className={styles.panel} data-panel-foot="">
        {sharing && <p className={typeLook("secondary", styles.note)}>{copy.sharing}</p>}
        {sent !== null && <Sent sent={sent} safeFailed={safeFailed} signedOut={signedOut} />}
        {/* Said safe, and in need again: the SOS is there to raise again. */}
        {(sent === null || sent.safe) && <Raise jobId={jobId} signedOut={signedOut} />}
      </div>
    </Sheet>
  );
}

/** The shield in a visit's header, and the sheet it opens. */
export function Safety({
  jobId,
  className,
}: {
  readonly jobId: string | null;
  readonly className?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  useEffect(onNewScreen, []);
  return (
    <>
      <IconButton
        className={className}
        d={GLYPHS.shield}
        label={copy.open}
        onClick={() => {
          setOpen(true);
          void readSos();
        }}
      />
      {open && (
        <SafetySheet
          jobId={jobId}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** How long one is on its way, its sheet closed, before the sheet opens again to say so. */
const SLOW_MS = 5_000;

/** Whether one on its way has been so for long with no sheet to say it: true once for each time one sets out. */
function useSlow({ sos, sending, sheets }: ReturnType<typeof useSos>): boolean {
  const waits = sending && sheets === 0 && (sos.state !== "sent" || sos.safe);
  const [slow, setSlow] = useState<"no" | "now" | "said">("no");
  if (!sending && slow !== "no") setSlow("no");
  if (sheets > 0 && slow === "now") setSlow("said");
  useEffect(() => {
    if (!waits || slow !== "no") return undefined;
    const late = setTimeout(() => {
      setSlow("now");
    }, SLOW_MS);
    return () => {
      clearTimeout(late);
    };
  }, [waits, slow]);
  return waits && slow === "now";
}

/**
 * An SOS that did not go, or is slow to, said over whatever screen or panel is showing, and after the app was closed:
 * the same sheet, opened by the app's frame, until it has gone or the technician closes it. What stands beneath is left
 * as it was. `technician` is who is signed in, null at the sign-in: another's is not said to them.
 */
export function UnsentSos({ technician }: { readonly technician: string | null }) {
  const account = useSos();
  const { sos, jobId, by, sheets } = account;
  const slow = useSlow(account);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (technician === null) {
      unsentAtSignIn();
      return undefined;
    }
    signedInSos(technician);
    // One the API has after all, its answer lost with the signal or while the app was put away.
    const again = () => void readSos();
    const seen = () => {
      if (document.visibilityState === "visible") void backInFront();
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", seen);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [technician]);
  const theirs = technician === null || by === technician;
  if (!open && (sos.state === "failed" || slow) && theirs && sheets === 0) setOpen(true);
  if (!open) return null;
  return (
    // Over anything, in the look of the visit's, whose sheet it is.
    <div data-look="light">
      <SafetySheet
        jobId={jobId}
        signedOut={technician === null}
        onClose={() => {
          setOpen(false);
        }}
      />
    </div>
  );
}
