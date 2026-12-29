// The Safety sheet, from the shield in a visit's header (docs/prompts/tech-redesign.md, "Safety"; docs/decisions/0248-
// safety.md): that ops can see the technician's location until the visit closes, while it is under way; the SOS held
// for three seconds, which alerts ops and shares where they are; and ops' line and 112. Once sent it says when, and
// "I'm safe" tells ops so; the SOS can be raised again after it, and the sheet starts afresh once ops have handled it.
// The sheet can be closed at any time, as the SOS goes too, and the SOS held again at any time. One that goes, or fails,
// with no sheet open opens it at once, over whatever screen or panel is showing, and one that is slow to does too. While
// it says it is on its way or did not go only its cross closes it, as that is the technician saying they know. Where the
// SOS stands is the app's to know (../lib/sos.ts).
//
// The sheet has one frame, whatever it says: the cross, "I'm safe", the SOS and the two calls each stand in a place of
// their own, kept while they are not drawn, and only the words change, in a room as tall as the tallest. "I'm safe" is a
// finger's width clear of the others, so no second press on any of them ever ends an alarm. What became of an SOS stands
// in the foot with the SOS, which never scrolls, so no window is too short for it.

import { GLYPHS } from "@maneman/brand/icons";
import { focusIfLost } from "@maneman/ui/arrival";
import { Button, ButtonLink, buttonLook } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { HoldButton } from "@maneman/ui/HoldButton";
import { Icon } from "@maneman/ui/Icon";
import { IconButton } from "@maneman/ui/IconButton";
import { Sheet, UNHURRIED } from "@maneman/ui/Sheet";
import { hiddenLook, VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { OPS_NUMBER } from "@maneman/web-kit/whatsapp";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ops, safety as copy } from "../content/first.ts";
import { buzz } from "../lib/haptics.ts";
import { checkedIn, closed } from "../lib/progress.ts";
import {
  type HeldOn,
  askAgain,
  backInFront,
  isUnknown,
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

/** What a sent one says, at its longest. */
const SENT = {
  withOps: (): readonly Line[] => [
    ["card", copy.sent(clock(LONGEST))],
    ["secondary", copy.sentBody],
  ],
  safe: (): readonly Line[] => [
    ["card", copy.sent(clock(LONGEST))],
    ["secondary", copy.safeSaid],
  ],
};

/** The SOS sent: when, and what happens now, as the prototype draws it, in a box ruled in the error's red. */
function Sent({ sent }: { readonly sent: { readonly at: string; readonly safe: string } }) {
  return (
    <div className={styles.sent} role="status">
      <p className={typeLook("card", styles.sentAt)}>{copy.sent(clock(sent.at))}</p>
      <p className={typeLook("secondary", styles.sentBody)}>{sent.safe === "said" ? copy.safeSaid : copy.sentBody}</p>
    </div>
  );
}

/** "I'm safe", until they say it. As it goes, a keyboard that was on it is on the sheet's title. */
function Safe() {
  const { sos } = useSos();
  const own = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const { current: button } = own;
    const title = button?.closest("dialog")?.querySelector("h2") ?? null;
    return () => {
      if (document.activeElement !== button) return;
      button?.blur();
      focusIfLost(title);
    };
  }, []);
  return (
    <Button
      ref={own}
      className={styles.safe}
      variant="secondary"
      size="action"
      busy={sos.state === "sent" && sos.safe === "going"}
      {...UNHURRIED}
      data-leaves=""
      onClick={() => void saySafe()}
    >
      {copy.safe}
    </Button>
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

type Line = readonly [look: "card" | "secondary", words: string];

/** The room of words that may be said here, never seen nor read out: it holds a place at its tallest. */
function Room({ className, lines }: { readonly className?: string | undefined; readonly lines: readonly Line[] }) {
  return (
    <div className={classes(styles.room, className)} aria-hidden="true">
      {lines.map(([look, words]) => (
        <p key={words} className={typeLook(look, styles.kept)} data-words={words} />
      ))}
    </div>
  );
}

/** A time as long as any is, its day with it. */
const LONGEST = "2025-09-24T17:28:00.000Z";

/** What is said of one on its way or not gone, of one they are safe after, and of an "I'm safe" that did not go. */
function Words() {
  const { sos, sending } = useSos();
  const safe = sos.state === "sent" && sos.safe === "said";
  const failed = sos.state === "failed";
  return (
    <div className={styles.words}>
      <Room
        className={styles.failed}
        lines={[
          ["card", copy.notSent(stamp(LONGEST))],
          ["secondary", copy.failed],
        ]}
      />
      <Room className={styles.sent} lines={SENT.safe()} />
      <Room lines={[["secondary", copy.safeFailed]]} />
      {safe && <Sent sent={sos} />}
      {failed && <NotSent at={sos.at} />}
      {sending && (
        // Beside "Not sent" the SOS shows it by its own mark, and it is read out.
        <p className={failed ? hiddenLook : typeLook("secondary", styles.sending)} role="status">
          {copy.sending}
        </p>
      )}
      {sos.state === "sent" && sos.safe === "failed" && (
        <p className={typeLook("secondary", styles.safeFailed)} role="alert">
          {copy.safeFailed}
        </p>
      )}
    </div>
  );
}

/** The SOS to hold. */
function Raise({ heldOn }: { readonly heldOn: HeldOn }) {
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
        onHeld={() => void raiseSos(heldOn)}
      >
        {copy.sos}
      </HoldButton>
      {/* The prototype draws no line: how to hold it is told to a screen reader alone. */}
      <VisuallyHidden id={holdId}>{copy.hold}</VisuallyHidden>
    </>
  );
}

const nothing = () => undefined;

/** The SOS's own place: the SOS to hold, and once ops have it, that it was sent. */
function SosPlace({ heldOn, mayRaise }: { readonly heldOn: HeldOn; readonly mayRaise: boolean }) {
  const { sos } = useSos();
  return (
    <div className={styles.place}>
      <Room className={styles.sent} lines={SENT.withOps()} />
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
      {mayRaise && <Raise heldOn={heldOn} />}
      {!mayRaise && sos.state === "sent" && <Sent sent={sos} />}
    </div>
  );
}

function SafetySheet({
  heldOn,
  signedOut = false,
  onClose,
}: {
  readonly heldOn: HeldOn;
  readonly signedOut?: boolean;
  readonly onClose: () => void;
}) {
  const sharing = useSharing(heldOn.jobId);
  const { sos, sending } = useSos();
  useLayoutEffect(sheetDrawn, []);
  const withOps = sos.state === "sent" && sos.safe !== "said";
  const mayBeSafe = withOps && !signedOut;
  const at = sos.state === "none" ? "" : sos.at;
  const safeFailed = sos.state === "sent" && sos.safe === "failed";
  return (
    <Sheet
      className={styles.sheet}
      title={copy.title}
      closeLabel={copy.close}
      crossOnly={sending || sos.state === "failed"}
      says={[sos.state, at, withOps, sending, safeFailed].join()}
      foot={
        <div className={styles.foot}>
          <Words />
          {/* Said safe, and in need again: it is there to raise again. Signed out it cannot go. */}
          <SosPlace heldOn={heldOn} mayRaise={!withOps && !signedOut} />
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
      <div className={styles.first} data-panel-foot="">
        <Room lines={[["secondary", copy.sharing]]} />
        <span
          className={buttonLook({
            variant: "secondary",
            size: "action",
            className: classes(styles.room, styles.kept, styles.safe),
          })}
          data-words={copy.safe}
          aria-hidden="true"
        />
        {mayBeSafe && <Safe />}
        {!mayBeSafe && sharing && <p className={typeLook("secondary", styles.sharing)}>{copy.sharing}</p>}
      </div>
    </Sheet>
  );
}

/** The shield in a visit's header, and the sheet it opens. */
export function Safety({ jobId, className }: { readonly jobId: string; readonly className?: string | undefined }) {
  const [open, setOpen] = useState(false);
  useEffect(onNewScreen, []);
  return (
    <>
      <IconButton
        // The way to the SOS answers whatever was pressed there before (packages/ui/standing.ts).
        data-at-once=""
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
          heldOn={{ on: "visit", jobId }}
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
  const waits = sending && sheets === 0 && (sos.state !== "sent" || sos.safe === "said");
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

/** How long after an answer that did not come, or said nothing new, ops are asked again. */
const AGAIN_MS = 5_000;

/** Asks again what is said and not known, for as long as it is and the app is in front. */
function useAskAgain(isAsked: boolean): void {
  useEffect(() => {
    if (!isAsked) return undefined;
    const again = setInterval(() => {
      if (document.visibilityState === "visible") void askAgain();
    }, AGAIN_MS);
    return () => {
      clearInterval(again);
    };
  }, [isAsked]);
}

/**
 * An SOS that went with no sheet open, did not go, or is slow to, said over whatever screen or panel is showing, and
 * after the app was closed: the same sheet, opened by the app's frame, until the technician closes it. What stands
 * beneath is left as it was. `technician` is who is signed in, null at the sign-in: another's is not said to them.
 */
export function UnsentSos({ technician }: { readonly technician: string | null }) {
  const account = useSos();
  const { sos, untold, jobId, by, sheets } = account;
  const slow = useSlow(account);
  useAskAgain(technician !== null && isUnknown(account));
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
  if (!open && (sos.state === "failed" || untold || slow) && theirs && sheets === 0) setOpen(true);
  if (!open) return null;
  return (
    // Over anything, in the look of the visit's, whose sheet it is.
    <div data-look="light">
      <SafetySheet
        heldOn={{ on: "alarm", jobId }}
        signedOut={technician === null}
        onClose={() => {
          setOpen(false);
        }}
      />
    </div>
  );
}
