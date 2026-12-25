// The account's data card: a copy of the client's data, and a concern raised and answered
// (docs/decisions/0049-dpdp.md).

import { InlineMessage } from "@maneman/ui/InlineMessage";
import { GRIEVANCE_MAX_CHARS } from "@rules/policy/grievances.ts";
import { CLIENT_ICONS, ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { longDate } from "@maneman/web-kit/dates";
import { useState, type ReactNode } from "react";
import { api, EXPORT_URL, type Profile } from "../api.ts";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { missing, profile } from "../content.ts";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import styles from "./profile.module.css";
import { Field, TextArea } from "@maneman/ui/Field";

type Grievance = Profile["grievances"][number];

/** Where a concern stands: still waiting for us, or answered on a day. */
function concernStatus(grievance: Grievance): string {
  if (grievance.answered_at === null) return profile.data.waiting;
  return profile.data.answered(longDate(grievance.answered_at));
}

/** A concern the client raised: when, where it stands, their own words, and our answer. */
function Concern({ grievance }: { grievance: Grievance }) {
  const copy = profile.data;
  return (
    <li className={styles.concern}>
      <p className={typeLook("secondary", styles.concernHead)}>
        {copy.concern(longDate(grievance.raised_at), concernStatus(grievance))}
      </p>
      <blockquote className={typeLook("body", classes(strong, styles.concernWords))}>{grievance.text}</blockquote>
      {grievance.response !== null && (
        <p className={typeLook("body", styles.concernAnswer)}>{copy.answer(grievance.response)}</p>
      )}
    </li>
  );
}

/** Why a concern did not go through: the day's allowance is spent, or anything else. */
function sendProblem(code: string): "limited" | "failed" {
  return code === "rate_limited" ? "limited" : "failed";
}

/** What the client writes to us: a grievance, up to the most it may be. */
function GrievanceField({ text, onText }: { text: string; onText: (text: string) => void }) {
  return (
    <Field className={styles.formField} label={profile.data.field}>
      {(control) => (
        <TextArea
          {...control}
          count
          required
          maxLength={GRIEVANCE_MAX_CHARS}
          value={text}
          onChange={(event) => {
            onText(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** Send the concern, or put it away; what is missing beneath. */
function ConcernButtons({ busy, empty, onCancel }: { busy: boolean; empty: boolean; onCancel: () => void }) {
  return (
    <>
      <div className={styles.row}>
        <Button
          variant="primary"
          size="control"
          className={styles.primary}
          type="submit"
          busy={busy}
          disabled={empty}
          aria-describedby={describedBy("concern-words", empty)}
        >
          {profile.data.send}
        </Button>
        <Button variant="secondary" size="control" className={styles.secondary} onClick={onCancel}>
          {profile.data.cancel}
        </Button>
      </div>
      <Missing id="concern-words" what={empty ? missing.concernWords : null} />
    </>
  );
}

/** The client's rights over their data: a copy of it, and a way to raise a concern. */
interface DataCardProps {
  readonly grievances: Profile["grievances"];
  /** The law's most days for an answer, as /api/me gives them; null where it did not. */
  readonly answerDays: number | null;
  readonly onRaised: () => void;
}

export function DataCard({ grievances, answerDays, onRaised }: DataCardProps) {
  const copy = profile.data;
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sent" | "failed" | "limited">("idle");
  // One concern per intent: every grievance ops see carries its own answer-time clock, and two
  // rows would be one client's one concern counted twice.
  const [busy, once] = useOneAtATime();

  const send = () =>
    once(async () => {
      const answer = await api.raiseGrievance(text);
      if (!answer.ok) {
        setState(sendProblem(answer.code));
        return;
      }
      setState("sent");
      setWriting(false);
      onRaised();
    });

  /** A concern: sent, being written, or the way to raise one. */
  function concern(): ReactNode {
    if (state === "sent") {
      return (
        <p className={typeLook("secondary", styles.cardHint)} role="status">
          {copy.sent(answerDays)}
        </p>
      );
    }
    if (!writing) return null;
    return (
      <form
        className={styles.confirm}
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <GrievanceField text={text} onText={setText} />
        {(state === "failed" || state === "limited") && (
          <InlineMessage tone="error" className={styles.error}>
            {state === "limited" ? copy.limited : copy.failed}
          </InlineMessage>
        )}
        <ConcernButtons
          busy={busy}
          empty={text.trim() === ""}
          onCancel={() => {
            setWriting(false);
          }}
        />
      </form>
    );
  }

  return (
    <section className={styles.card} aria-labelledby="data">
      <h2 className={typeLook("secondary", classes(strong, styles.cardLabel))} id="data">
        {copy.label}
      </h2>
      <ListRows className={styles.rows}>
        <ListRow icon={ICONS.download} title={copy.download} href={EXPORT_URL} download chevron />
        {state !== "sent" && !writing && (
          <ListRow
            icon={CLIENT_ICONS.concern}
            title={copy.raise}
            onClick={() => {
              setWriting(true);
            }}
            chevron
          />
        )}
      </ListRows>
      {concern()}
      {grievances.length > 0 && (
        <ul className={styles.concerns} aria-label={copy.concerns}>
          {grievances.map((grievance) => (
            <Concern key={grievance.id} grievance={grievance} />
          ))}
        </ul>
      )}
    </section>
  );
}
