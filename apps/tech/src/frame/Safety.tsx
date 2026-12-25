// The Safety sheet, from the shield in a visit's header (docs/prompts/tech-redesign.md, "Safety"; docs/decisions/0248-
// safety.md): that ops can see the technician's location until the visit closes, while it is under way; the SOS held
// for three seconds, which alerts ops and shares where they are; and ops' line and 112. Once sent it says when, and
// "I'm safe" tells ops so; the SOS can be raised again after it, and the sheet starts afresh once ops have handled it.
// The sheet can be closed at any time, as the SOS goes too; one that fails then opens it again, to say so.

import { GLYPHS } from "@maneman/brand/icons";
import { Button, ButtonLink } from "@maneman/ui/Button";
import { HoldButton } from "@maneman/ui/HoldButton";
import { Icon } from "@maneman/ui/Icon";
import { IconButton } from "@maneman/ui/IconButton";
import { Sheet } from "@maneman/ui/Sheet";
import { VisuallyHidden } from "@maneman/ui/VisuallyHidden";
import { useAsync, valueOr } from "@maneman/ui/useAsync";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { OPS_NUMBER } from "@maneman/web-kit/whatsapp";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api } from "../api.ts";
import { ops, safety as copy } from "../content.ts";
import { buzz } from "../lib/haptics.ts";
import { checkedIn, closed } from "../lib/progress.ts";
import { signatureOf, useOutbox } from "../lib/useOutbox.ts";
import { clock } from "../lib/when.ts";
import { readPosition } from "../lib/where.ts";
import { keptJob } from "../store/jobs.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./safety.module.css";

/** Where an SOS stands on this phone: not sent, sent at a time (and whether they said they are safe), or refused. */
type SosState =
  | { readonly state: "none" }
  | { readonly state: "sent"; readonly at: string; readonly safe: boolean }
  | { readonly state: "failed" };

/**
 * An SOS that did not go and is not said yet. Kept by the app, not the screen it was raised on, which may have been left
 * while it was on its way: the shield there now says it, or that of the next visit's screen opened.
 */
const unsaid = { failed: false, say: new Set<() => void>() };

function didNotGo(): void {
  unsaid.failed = true;
  for (const say of unsaid.say) say();
}

/** Runs `onFailed` for an SOS that did not go, once. */
function useDidNotGo(onFailed: () => void): void {
  const told = useRef(onFailed);
  useEffect(() => {
    told.current = onFailed;
  });
  useEffect(() => {
    const say = () => {
      if (!unsaid.failed) return;
      unsaid.failed = false;
      told.current();
    };
    unsaid.say.add(say);
    say();
    return () => {
      unsaid.say.delete(say);
    };
  }, []);
}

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

/** The SOS sent: when, and "I'm safe" until they say it, with a word where that did not reach ops. */
function Sent({
  sent,
  safeFailed,
  onSafe,
}: {
  readonly sent: { readonly at: string; readonly safe: boolean };
  readonly safeFailed: boolean;
  readonly onSafe: () => void;
}) {
  return (
    <>
      {/* As the prototype draws it: when, and what happens now, in a box ruled in the error's red. */}
      <div className={styles.sent} role="status">
        <p className={typeLook("card", styles.sentAt)}>{copy.sent(sent.at)}</p>
        <p className={typeLook("secondary", styles.sentBody)}>{sent.safe ? copy.safeSaid : copy.sentBody}</p>
      </div>
      {!sent.safe && (
        <Button variant="secondary" size="action" onClick={onSafe}>
          {copy.safe}
        </Button>
      )}
      {!sent.safe && safeFailed && (
        <p className={typeLook("secondary", styles.failed)} role="alert">
          {copy.safeFailed}
        </p>
      )}
    </>
  );
}

function SafetySheet({
  jobId,
  sos,
  sending,
  safeFailed,
  onSos,
  onSafe,
  onClose,
}: {
  readonly jobId: string | null;
  readonly sos: SosState;
  readonly sending: boolean;
  readonly safeFailed: boolean;
  readonly onSos: () => void;
  readonly onSafe: () => void;
  readonly onClose: () => void;
}) {
  const holdId = useId();
  const sharing = useSharing(jobId);
  const sent = sos.state === "sent" ? sos : null;
  return (
    <Sheet
      title={copy.title}
      closeLabel={copy.close}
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
      onClose={onClose}
    >
      <div className={styles.panel}>
        {sharing && <p className={typeLook("secondary", styles.note)}>{copy.sharing}</p>}
        {sent !== null && <Sent sent={sent} safeFailed={safeFailed} onSafe={onSafe} />}
        {/* Said safe, and in need again: the SOS is there to raise again. */}
        {(sent === null || sent.safe) && (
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
              onHeld={onSos}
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
        {sos.state === "failed" && (
          <p className={typeLook("secondary", styles.failed)} role="alert">
            {copy.failed}
          </p>
        )}
      </div>
    </Sheet>
  );
}

/**
 * Where the technician's SOS stands, read from the API as the sheet opens, and the two things done from it: raised,
 * straight to the API and never queued, as it must reach ops now or say it did not, with the visit and a quick reading
 * of where the phone is, a closer one following once the phone has it; and "I'm safe".
 */
function useSos(jobId: string | null) {
  const [sos, setSos] = useState<SosState>({ state: "none" });
  const [safeFailed, setSafeFailed] = useState(false);
  const [sending, once] = useOneAtATime();
  const ownId = useRef<string | null>(null);
  // Counts the raises, so a read that set out before one never undoes what it answered.
  const raised = useRef(0);
  const read = async () => {
    const before = raised.current;
    const answer = await api.ownSos();
    if (!answer.ok || raised.current !== before) return;
    // Handled by ops since: the sheet starts afresh.
    if (answer.body.sos === null) {
      ownId.current = null;
      setSafeFailed(false);
      setSos((was) => (was.state === "sent" ? { state: "none" } : was));
      return;
    }
    ownId.current = answer.body.sos.id;
    setSos({ state: "sent", at: clock(answer.body.sos.sent_at), safe: answer.body.sos.safe });
  };
  const raise = () =>
    once(async () => {
      raised.current += 1;
      setSafeFailed(false);
      const answer = await api.sos(jobId, await readPosition("quick"));
      // A read that set out while this one was on its way answers from before it.
      raised.current += 1;
      if (!answer.ok) {
        didNotGo();
        return;
      }
      buzz();
      ownId.current = answer.body.id;
      setSos({ state: "sent", at: clock(answer.body.sent_at), safe: answer.body.safe });
      // A closer reading, once the phone has it, brings the SOS up to date; it raises nothing again.
      const id = answer.body.id;
      void readPosition("close").then((close) => (close === null ? undefined : api.sosPosition(id, close)));
    });
  const safe = () =>
    once(async () => {
      if (ownId.current === null) return;
      const answer = await api.sosSafe(ownId.current);
      setSafeFailed(!answer.ok);
      if (answer.ok) setSos((was) => (was.state === "sent" ? { ...was, safe: true } : was));
    });
  const failed = () => {
    setSos({ state: "failed" });
  };
  return { sos, sending, safeFailed, read, raise, safe, failed };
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
  const { sos, sending, safeFailed, read, raise, safe, failed } = useSos(jobId);
  useDidNotGo(() => {
    failed();
    setOpen(true);
  });
  return (
    <>
      <IconButton
        className={className}
        d={GLYPHS.shield}
        label={copy.open}
        onClick={() => {
          setOpen(true);
          void read();
        }}
      />
      {open && (
        <SafetySheet
          jobId={jobId}
          sos={sos}
          sending={sending}
          safeFailed={safeFailed}
          onSos={() => void raise()}
          onSafe={() => void safe()}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
