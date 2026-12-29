// The account's data card: a copy of the client's data, and a concern raised and answered
// (docs/decisions/0049-dpdp.md).

import { GRIEVANCE_MAX_CHARS } from "@rules/policy/grievances.ts";
import { CLIENT_ICONS, ICONS } from "@maneman/brand/icons";
import { Button } from "@maneman/ui/Button";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { longDate } from "@maneman/web-kit/dates";
import { useState, type ReactNode } from "react";
import { api, EXPORT_URL, type Profile } from "../api.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { useMissing } from "@maneman/ui/useMissing";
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
function GrievanceField(props: { text: string; error: string | null; onText: (text: string) => void }) {
  return (
    <Field className={styles.formField} label={profile.data.field} error={props.error}>
      {(control) => (
        <TextArea
          {...control}
          count
          required
          maxLength={GRIEVANCE_MAX_CHARS}
          value={props.text}
          onChange={(event) => {
            props.onText(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

/** Send the concern, or put it away. */
function ConcernButtons({ busy, onCancel }: { busy: boolean; onCancel: () => void }) {
  return (
    <div className={styles.row}>
      <Button variant="primary" size="control" className={styles.primary} type="submit" busy={busy}>
        {profile.data.send}
      </Button>
      <Button variant="secondary" size="control" className={styles.secondary} onClick={onCancel}>
        {profile.data.cancel}
      </Button>
    </div>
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
  const [state, setState] = useState<"idle" | "failed" | "limited">("idle");
  const needs = useMissing({ text: text.trim() === "" ? missing.concernWords : null });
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
      setText("");
      setWriting(false);
      onRaised();
      say({ words: copy.sent(answerDays) });
    });

  /** A concern being written. */
  function concern(): ReactNode {
    if (!writing) return null;
    return (
      <form
        className={styles.confirm}
        aria-busy={busy}
        noValidate
        onSubmit={(event) => {
          setState("idle");
          needs.press(send)(event);
        }}
      >
        <GrievanceField text={text} error={needs.at("text")} onText={setText} />
        {state !== "idle" && <Refusal said={copy[state]} />}
        <ConcernButtons
          busy={busy}
          onCancel={() => {
            setWriting(false);
          }}
        />
      </form>
    );
  }

  return (
    <section className={styles.card} aria-labelledby="data">
      <h2 className={typeLook("card", styles.cardLabel)} id="data">
        {copy.label}
      </h2>
      <ListRows className={styles.rows}>
        <ListRow icon={ICONS.download} title={copy.download} href={EXPORT_URL} download />
        {!writing && (
          <ListRow
            icon={CLIENT_ICONS.concern}
            title={copy.raise}
            onClick={() => {
              setWriting(true);
            }}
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
