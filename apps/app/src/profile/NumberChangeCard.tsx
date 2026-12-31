// The account's mobile number, and a change of it: both numbers proved by a code each, in a sheet (./NumberSheet.tsx),
// then ops decide. The card says where a change stands.

import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Refusal } from "@maneman/ui/Refusal";
import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { say, type Undo } from "@maneman/ui/say";
import { typeLook } from "@maneman/ui/type";
import { isRefused } from "@maneman/ui/useLoad";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate } from "@maneman/web-kit/dates";
import { keptWhole } from "@maneman/web-kit/kept-whole";
import { plainDay } from "@maneman/web-kit/plain-date";
import { useState } from "react";
import { api, pressedBy, type NumberChange, type Profile } from "../api.ts";
import { booking, profile } from "../content.ts";
import { NumberSheet } from "./NumberSheet.tsx";
import styles from "./profile.module.css";

const copy = profile.change;
const QUIET = typeLook("secondary", styles.quiet);

interface CardProps {
  /** The number now. */
  readonly mobile: string;
  readonly change: NumberChange | null;
  readonly decided: Profile["number_change_decided"];
  /** Reads the profile, and draws it; null where nobody answers. */
  readonly read: () => Promise<Profile | null>;
  /** The change taken back, as the API said: drawn as gone until the profile is next read. */
  readonly onWithdrawn: () => void;
}

/** What ops decided about the client's last change of number, with their reason for a rejection. */
function Decided({ decided }: { decided: NonNullable<Profile["number_change_decided"]> }) {
  const date = plainDay(indiaDate(decided.decided_at));
  return (
    <>
      <p className={QUIET}>
        {decided.state === "confirmed"
          ? copy.confirmed(decided.new_mobile, date)
          : copy.rejected(decided.new_mobile, date)}
      </p>
      {decided.reason !== null && <p className={QUIET}>{copy.why(decided.reason)}</p>}
    </>
  );
}

/**
 * Puts back the change taken back. One tried again may have landed the first time, and is refused then: it is put back
 * where the change under way now is that same one. With no answer at all, it is tried again. Nothing is sent or said once
 * the page is no longer theirs who took it back.
 */
const putBack =
  (id: string, isTheirs: () => boolean): Undo =>
  async () => {
    if (!isTheirs()) return null;
    const answer = await api.restoreNumberChange(id);
    if (!isTheirs()) return null;
    if (answer.ok) return null;
    if (answer.status === 409) return copy.tooLate;
    const now = await api.profile();
    if (!isTheirs()) return null;
    if (now.ok && now.body.number_change?.request_id === id) return null;
    return now.ok && answer.status === 404
      ? copy.tooLate
      : { words: now.ok ? copy.failed : booking.notChecked, undo: putBack(id, isTheirs) };
  };

/**
 * Until ops decide it, the client can take the change back; why it could not be is said beside its own button. The device
 * that asked for it takes it back at once, with Undo. On any other it cannot be put back, so it is asked first.
 */
function Withdrawal({ change, read, onWithdrawn }: { change: NumberChange } & Pick<CardProps, "read" | "onWithdrawn">) {
  const id = change.request_id;
  // By the API's clock, as a decision's time is: one made before this was of another change.
  const [firstSeen] = useState(apiNow);
  const [problem, setProblem] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [busy, once] = useOneAtATime();
  const withdraw = async () => {
    const isTheirs = pressedBy();
    const answer = await api.withdrawNumberChange(id);
    if (!isTheirs()) return null;
    if (answer.ok) onWithdrawn();
    // Decided first, or never answered: what stands says what became of it.
    const now = await read();
    if (!isTheirs()) return null;
    const isKnown = answer.ok || answer.status === 409;
    if (!isKnown && now === null) return isRefused(answer.status) ? copy.failed : booking.notChecked;
    if (!isKnown && now?.number_change?.request_id === id) return copy.failed;
    setIsAsking(false);
    const isDecided = Date.parse(now?.number_change_decided?.decided_at ?? "") >= firstSeen;
    if (answer.ok || (!isKnown && !isDecided))
      say(change.asked_here ? { words: copy.withdrawn, undo: putBack(id, isTheirs) } : { words: copy.withdrawn });
    return null;
  };
  const press = () => {
    if (change.asked_here)
      void once(async () => {
        setProblem(await withdraw());
      });
    else setIsAsking(true);
  };
  return (
    <>
      {problem !== null && <Refusal said={problem} />}
      <Button variant="secondary" size="control" busy={busy} onClick={press}>
        {copy.withdraw}
      </Button>
      {isAsking && (
        <ConfirmSheet
          act="number-change.withdraw"
          yes={copy.withdraw}
          no={copy.keep}
          tone="danger"
          onYes={withdraw}
          onNo={() => {
            setIsAsking(false);
          }}
        />
      )}
    </>
  );
}

export function NumberChangeCard({ mobile, change, decided, read, onWithdrawn }: CardProps) {
  /** The sheet's change; "none" where it asks for the new number, with none under way. */
  const [openOn, setOpenOn] = useState<string | null>(null);
  const standing = change?.request_id ?? "none";
  if (openOn !== null && openOn !== standing) {
    // Withdrawn elsewhere or decided, the sheet gives way to the card, which says so; another begun is drawn in its place.
    setOpenOn(change?.state === "verifying" ? standing : null);
  } else if (openOn !== null && change?.state === "awaiting_ops") setOpenOn(null);

  const open = () => {
    setOpenOn(standing);
  };
  return (
    <Card as="section" labelledBy="change">
      <div className={styles.stack}>
        <h2 className={typeLook("card", styles.name)} id="change">
          {copy.label}
        </h2>
        <p className={typeLook("body", styles.said)}>{keptWhole(mobile)}</p>
        {change === null && decided !== null && <Decided decided={decided} />}
        {change?.state === "awaiting_ops" && <p className={QUIET}>{copy.waiting(change.new_mobile)}</p>}
        {change?.state === "verifying" && (
          <>
            <p className={QUIET}>{copy.oldCode}</p>
            <p className={QUIET}>{copy.newCode(change.new_mobile)}</p>
          </>
        )}
        {change?.state !== "awaiting_ops" && (
          <Button variant="secondary" size="control" onClick={open}>
            {change === null ? copy.start : copy.check}
          </Button>
        )}
        {/* Another change is another question: Yes to the last one is no answer to it. */}
        {change !== null && <Withdrawal key={change.request_id} {...{ change, read, onWithdrawn }} />}
      </div>
      {openOn !== null && (
        <NumberSheet
          {...{ mobile, change, read }}
          onClose={() => {
            setOpenOn(null);
          }}
        />
      )}
    </Card>
  );
}
