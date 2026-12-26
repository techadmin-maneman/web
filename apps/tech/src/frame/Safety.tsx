// The Safety sheet, from the shield in a visit's header (docs/prompts/tech-redesign.md, "Safety"; docs/decisions/0248-
// safety.md): that ops can see the technician's location until the visit closes, while it is under way; the SOS held
// for three seconds, which alerts ops and shares where they are; and ops' line and 112. Once sent it says when, and
// "I'm safe" tells ops so; the SOS can be raised again after it, and the sheet starts afresh once ops have handled it.
// The sheet can be closed at any time, as the SOS goes too, and the SOS held again at any time. One that is slow to go
// opens the sheet again, and one that fails opens it at once, over whatever screen or panel is showing. While it says
// either only its cross closes it, as that is the technician saying they know. Where the SOS stands is the app's to know
// (../lib/sos.ts).
//
// The SOS stands in one place, at the foot over the two calls, whatever is said above it. Once ops have it, what is said
// stands there instead, and "I'm safe" well clear of it above: a finger still down, or a second hold, ends no alarm.

import { GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { HoldButton } from "@maneman/ui/HoldButton";
import { Icon } from "@maneman/ui/Icon";
import { IconButton } from "@maneman/ui/IconButton";
import { Sheet } from "@maneman/ui/Sheet";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { OPS_NUMBER } from "@maneman/web-kit/whatsapp";
import { useCallback, useEffect, useId, useLayoutEffect, useState, type ReactNode } from "react";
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

/** The SOS sent: when, and what happens now, as the prototype draws it, in a box ruled in the error's red. */
function Sent({ sent }: { readonly sent: { readonly at: string; readonly safe: boolean } }) {
  return (
    <div className={styles.sent} role="status">
      <p className={typeLook("card", styles.sentAt)}>{copy.sent(clock(sent.at))}</p>
      <p className={typeLook("secondary", styles.sentBody)}>{sent.safe ? copy.safeSaid : copy.sentBody}</p>
    </div>
  );
}

/** "I'm safe", until they say it, with a word where that did not reach ops. */
function Safe({ failed }: { readonly failed: boolean }) {
  return (
    <div className={styles.safe}>
      <Button variant="secondary" size="action" onClick={() => void saySafe()}>
        {copy.safe}
      </Button>
      {failed && (
        <p className={typeLook("secondary", styles.failedLine)} role="alert">
          {copy.safeFailed}
        </p>
      )}
    </div>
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

/** That one is on its way, or did not go. */
function Going() {
  const { sos, sending } = useSos();
  return (
    <>
      {sending && (
        <p className={typeLook("secondary", styles.sending)} role="status">
          {copy.sending}
        </p>
      )}
      {sos.state === "failed" && <NotSent at={sos.at} />}
    </>
  );
}

/** The SOS to hold. */
function Raise({ jobId }: { readonly jobId: string | null }) {
  const holdId = useId();
  const { sending } = useSos();
  return (
    <>
      <HoldButton
        className={styles.sos}
        sub={<span className={styles.sub}>{copy.sosSub}</span>}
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
  );
}

const nothing = () => undefined;

/** What is said where the SOS stood, over all of its room: nothing that can be pressed comes nearer. */
function InItsPlace({ children }: { readonly children: ReactNode }) {
  return (
    <div className={styles.place}>
      <div className={styles.room} aria-hidden="true">
        <HoldButton
          className={styles.sos}
          sub={<span className={styles.sub}>{copy.sosSub}</span>}
          disabled
          onHeld={nothing}
        >
          {copy.sos}
        </HoldButton>
      </div>
      <div className={styles.instead}>{children}</div>
    </div>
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
  const { sos, sending, safeFailed } = useSos();
  useLayoutEffect(sheetDrawn, []);
  const sent = sos.state === "sent" ? sos : null;
  const withOps = sent !== null && !sent.safe;
  // Said safe, and in need again: the SOS is there to raise again. Signed out it cannot go, and the calls alone are left.
  const mayRaise = !withOps && !signedOut;
  const at = sos.state === "none" ? "" : sos.at;
  return (
    <Sheet
      title={copy.title}
      closeLabel={copy.close}
      crossOnly={sending || sos.state === "failed"}
      says={[sos.state, at, withOps, sending, safeFailed, sharing].join()}
      foot={
        <div className={styles.foot}>
          {mayRaise && <Raise jobId={jobId} />}
          {!mayRaise && (
            <InItsPlace>
              {sent !== null && <Sent sent={sent} />}
              {!withOps && <Going />}
            </InItsPlace>
          )}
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
        </div>
      }
      onClose={() => {
        putAway();
        onClose();
      }}
    >
      {/* Marked as its foot is, so a message with no room above the sheet stands clear of "I'm safe" too. */}
      <div className={styles.panel} data-panel-foot="">
        {withOps && !signedOut && <Safe failed={safeFailed} />}
        {mayRaise && sent !== null && <Sent sent={sent} />}
        {mayRaise && <Going />}
        {sharing && <p className={typeLook("secondary", styles.note)}>{copy.sharing}</p>}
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
