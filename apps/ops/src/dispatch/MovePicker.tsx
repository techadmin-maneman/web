// The reason a move must carry, asked before anything is sent; the server still runs the clash check
// (docs/decisions/0034-clash-check.md). No amount is shown, since a move ops make never charges the client
// (src/policy/dispatch.ts), and the WhatsApp line shows only for a client who has not said no to it, the panel saying to call
// any other (docs/decisions/0069-dispatch-under-concurrency.md).

import { REASON_MAX_CHARS } from "@rules/policy/decision-reasons.ts";
import { CancelButton } from "@maneman/ui/CancelButton";
import { Button } from "@maneman/ui/Button";
import { Drawer } from "@maneman/ui/Drawer";
import { ChoiceGroup, Field, Radio, Select, TextArea } from "@maneman/ui/Field";
import { clockOf } from "@maneman/web-kit/dates";
import { useMissing } from "@maneman/ui/useMissing";
import { useState } from "react";
import type { MoveReason } from "../api.ts";
import type { Sent } from "./useMove.ts";
import { dispatch } from "../content.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./move-picker.module.css";
import { phoneWords } from "../lib/phone.ts";
import {
  asksTheClientOf,
  changesTime,
  fullNameOf,
  personOf,
  startOf,
  whenOf,
  type Job,
  type Target,
  windowWord,
} from "./job.ts";
import { apiNow } from "@maneman/web-kit/clock";
import { plainDay } from "@maneman/web-kit/plain-date";

const AN_HOUR = 60 * 60 * 1000;

/** The notice the visit was sold under, in hours, when the visit is inside it: the board answers with one more line. */
function noticeInside(job: Job, now: Date): number | null {
  if (job.kind !== "block") return null;
  const starts = new Date(job.block.starts_at).getTime() - now.getTime();
  return starts < job.block.notice_hours * AN_HOUR ? job.block.notice_hours : null;
}

/** What the client hears of this move, in the panel's words, and whether the button may promise a message. */
function noticeOf(job: Job, to: Target, landsAt: string | null): { readonly line: string; readonly messaged: boolean } {
  const copy = dispatch.move;
  const person = personOf(job);
  if (!changesTime(job, to, landsAt)) return { line: copy.sameTime, messaged: false };
  const badge = job.kind === "block" ? job.block.badge : job.job.badge;
  const paid = badge === "prepaid" || badge === "credit";
  const withPayment = (line: string) => (paid ? `${line} ${copy.carries}` : line);
  if (person === null) return { line: withPayment(copy.noClient), messaged: false };
  if (person.whatsapp_visits) return { line: withPayment(copy.note(fullNameOf(job))), messaged: true };
  if (person.number_wrong === true) return { line: withPayment(copy.numberWrong), messaged: false };
  return { line: withPayment(copy.call(person.name, phoneWords(person.mobile))), messaged: false };
}

/** "Move and notify" only where a message will go; "Ask Rohit Malhotra to confirm" where the client is asked instead. */
function sendLabel(job: Job, messaged: boolean, asking: boolean): string {
  const copy = dispatch.move;
  if (asking) return copy.askSend(fullNameOf(job));
  return messaged ? copy.send : copy.sendQuietly;
}

/** What the client hears when they are asked: on WhatsApp, or by a call from ops. */
function askLine(job: Job): string {
  const person = personOf(job);
  if (person === null || person.whatsapp_visits) return dispatch.move.ask(fullNameOf(job));
  if (person.number_wrong === true) return dispatch.move.numberWrong;
  return dispatch.move.askCall(person.name, phoneWords(person.mobile));
}

/** "Sat 20 Sep, 10:30 am" where the board knows the start the move takes; else "Sat 20 Sep, morning". */
function landsWords(to: Target, landsAt: string | null): string {
  if (landsAt !== null) return `${plainDay(to.date)}, ${clockOf(landsAt)}`;
  return `${plainDay(to.date)}, ${windowWord(to.window)}`;
}

/** Where the job stands now, by its start: "Fri 19 Sep, 9:00 am". */
function stoodWords(job: Job): string | null {
  const { date } = whenOf(job);
  return date === null ? null : `${plainDay(date)}, ${clockOf(startOf(job))}`;
}

interface Props {
  readonly job: Job;
  readonly to: Target;
  /** The starts the move can take there, earliest first, as the server answered; none where it could not say. */
  readonly starts: readonly string[];
  /** Ops blacked out the day the move goes to, so it goes only with a reason. */
  readonly blackout: boolean;
  readonly sending: boolean;
  /** Ops chose, after the drawer's warning, to clear the technician's check-in. */
  readonly clearingCheckIn: boolean;
  /** `asking`: the client is asked to confirm the move rather than told of it (ADR 0115). */
  readonly onSend: (sent: Sent) => void;
  readonly onCancel: () => void;
}

/** Where the visit lands: from where it stood, or at the same time with another technician. */
function whenWords(stood: string | null, lands: string): string {
  const copy = dispatch.move;
  if (stood === null) return copy.to(lands);
  return stood === lands ? copy.stays(lands) : copy.fromTo(stood, lands);
}

/** The start in the window the move goes to, the earliest chosen first. */
function StartChoice(props: {
  readonly starts: readonly string[];
  readonly chosen: string | null;
  readonly sending: boolean;
  readonly onChoose: (start: string) => void;
}) {
  return (
    <Field className={styles.start} label={dispatch.move.start}>
      {(control) => (
        <Select
          {...control}
          width="choice"
          value={props.chosen ?? ""}
          disabled={props.sending}
          onChange={(event) => {
            props.onChoose(event.target.value);
          }}
        >
          {props.starts.map((start) => (
            <option key={start} value={start}>
              {clockOf(start)}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

/** Why a visit goes onto a day blacked out. */
function BlackoutReason(props: {
  readonly reason: string;
  readonly sending: boolean;
  readonly error: string | null;
  readonly onReason: (reason: string) => void;
}) {
  return (
    <Field className={styles.blackoutReason} label={dispatch.move.blackoutReason} error={props.error}>
      {(control) => (
        <TextArea
          {...control}
          maxLength={REASON_MAX_CHARS}
          value={props.reason}
          disabled={props.sending}
          onChange={(event) => {
            props.onReason(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

export function MovePicker({ job, to, starts, blackout, sending, clearingCheckIn, onSend, onCancel }: Props) {
  const [reason, setReason] = useState<MoveReason | null>(null);
  // A start the Day view placed the job at stands, while the server still offers it.
  const placed = to.start !== undefined && starts.includes(to.start) ? to.start : undefined;
  // The start chosen in the sheet, else the one placed, once the server's starts have come, else the first.
  const [chosen, setLandsAt] = useState<string | null>(null);
  const landsAt = chosen !== null && starts.includes(chosen) ? chosen : (placed ?? starts[0] ?? null);
  const [blackoutReason, setBlackoutReason] = useState("");
  const copy = dispatch.move;

  const lands = landsWords(to, landsAt);
  const stood = stoodWords(job);
  const notice = noticeOf(job, to, landsAt);
  const inside = noticeInside(job, new Date(apiNow()));
  const typed = blackoutReason.trim();
  const missing = useMissing({ reason: reason === null ? "" : null, blackout: blackout && typed === "" ? "" : null });
  const asking = asksTheClientOf(job, to, reason);

  return (
    <Drawer
      title={copy.title(fullNameOf(job), to.technician.name)}
      sub={whenWords(stood, lands)}
      busy={sending}
      onClose={onCancel}
      foot={
        <>
          <CancelButton disabled={sending} onClick={onCancel} />
          <Button
            variant="primary"
            busy={sending}
            busyLabel={asking ? copy.asking : copy.sending}
            onClick={missing.press(() => {
              if (reason !== null)
                onSend({ reason, blackoutReason: blackout ? typed : null, asking, startsAt: landsAt });
            })}
          >
            {sendLabel(job, notice.messaged, asking)}
          </Button>
        </>
      }
    >
      {starts.length > 1 && <StartChoice starts={starts} chosen={landsAt} sending={sending} onChoose={setLandsAt} />}
      <ChoiceGroup
        className={styles.reasons}
        legend={copy.legend}
        disabled={sending}
        ruled
        error={missing.at("reason")}
      >
        {copy.reasons.map((each) => (
          <Radio
            key={each.reason}
            label={each.label}
            name="move-reason"
            value={each.reason}
            checked={reason === each.reason}
            onChange={() => {
              setReason(each.reason);
            }}
          />
        ))}
      </ChoiceGroup>
      {blackout && (
        <>
          <p className={typeLook("body", styles.consequence)}>{copy.blackout(plainDay(to.date))}</p>
          <BlackoutReason
            reason={blackoutReason}
            sending={sending}
            error={missing.at("blackout")}
            onReason={setBlackoutReason}
          />
        </>
      )}
      <p className={typeLook("body", styles.consequence)}>{asking ? askLine(job) : notice.line}</p>
      {inside !== null && <p className={typeLook("body", styles.consequence)}>{copy.soon(inside)}</p>}
      {clearingCheckIn && <p className={typeLook("body", styles.consequence)}>{copy.checkInCleared}</p>}
    </Drawer>
  );
}
