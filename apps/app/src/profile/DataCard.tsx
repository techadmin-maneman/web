// The account's data card: a copy of the client's data, and a concern raised, in a sheet, and answered
// (docs/decisions/0049-dpdp.md).

import { GRIEVANCE_MAX_CHARS } from "@rules/policy/grievances.ts";
import { CLIENT_ICONS, ICONS } from "@maneman/brand/icons";
import { Card } from "@maneman/ui/Card";
import { classes } from "@maneman/ui/classes";
import { Field, TextArea } from "@maneman/ui/Field";
import { ListRow, ListRows } from "@maneman/ui/ListRow";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { Spinner } from "@maneman/ui/Spinner";
import { strong, typeLook } from "@maneman/ui/type";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { longDate } from "@maneman/web-kit/dates";
import { saveBlob } from "@maneman/web-kit/save-blob";
import { useState } from "react";
import { api, pressedBy, type Profile } from "../api.ts";
import { booking, missing, profile } from "../content.ts";
import { EditSheet } from "../frame/EditSheet.tsx";
import { became } from "../lib/became.ts";
import styles from "./profile.module.css";

type Grievance = Profile["grievances"][number];

const copy = profile.data;

/** What the copy is saved as, the API's own name for it (src/routes/client/data.ts). */
const COPY_NAME = "maneman-my-data.html";

/** Where a concern stands: still waiting for us, or answered on a day. */
function concernStatus(grievance: Grievance): string {
  if (grievance.answered_at === null) return copy.waiting;
  return copy.answered(longDate(grievance.answered_at));
}

/** A concern the client raised: when, where it stands, their own words, and our answer. */
function Concern({ grievance }: { grievance: Grievance }) {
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

interface DataCardProps {
  readonly grievances: Profile["grievances"];
  /** The law's most days for an answer, as /api/me gives them; null where it did not. */
  readonly answerDays: number | null;
  /** Reads the profile, and draws it; null where nobody answers. */
  readonly read: () => Promise<Profile | null>;
}

/** One whose answer was lost is looked for among those still open, as the API takes the same words, still open, as one. */
function ConcernSheet({ answerDays, read, onClose }: Omit<DataCardProps, "grievances"> & { onClose: () => void }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const needs = useMissing({ text: text.trim() === "" ? missing.concernWords : null });
  const [busy, once] = useOneAtATime();
  const send = () =>
    once(async () => {
      setProblem(null);
      let refused: string = copy.failed;
      const raise = async () => {
        const answer = await api.raiseGrievance(text);
        if (!answer.ok && answer.code === "rate_limited") refused = copy.limited;
        return answer;
      };
      const isOpen = async () => {
        const now = await read();
        return now === null ? null : now.grievances.some((each) => each.state === "open" && each.text === text.trim());
      };
      const came = await became(raise, isOpen);
      if (came === "left") return;
      if (came !== "done") {
        setProblem(came === "unknown" ? booking.notChecked : refused);
        return;
      }
      onClose();
      say({ words: copy.sent(answerDays) });
    });
  return (
    <EditSheet
      title={copy.raise}
      saveLabel={copy.send}
      cancelLabel={copy.cancel}
      onSave={needs.press(send)}
      {...{ busy, problem, onClose }}
    >
      <Field label={copy.field} error={needs.at("text")}>
        {(control) => (
          <TextArea
            {...control}
            count
            required
            maxLength={GRIEVANCE_MAX_CHARS}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
        )}
      </Field>
    </EditSheet>
  );
}

/** The client's rights over their data: a copy of it, and a way to raise a concern. */
export function DataCard({ grievances, answerDays, read }: DataCardProps) {
  const [isWriting, setIsWriting] = useState(false);
  const [isFailed, setIsFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const download = () =>
    once(async () => {
      setIsFailed(false);
      const isTheirs = pressedBy();
      if (!isTheirs()) return;
      const answer = await api.myData();
      if (!isTheirs()) return;
      if (answer.ok) saveBlob(COPY_NAME, answer.body);
      else setIsFailed(true);
    });
  return (
    <Card as="section" labelledBy="data">
      <div className={styles.stack}>
        <h2 className={typeLook("card", styles.name)} id="data">
          {copy.label}
        </h2>
        <ListRows inPanel className={styles.rows}>
          <ListRow
            icon={ICONS.download}
            title={copy.download}
            chevron={false}
            busy={busy}
            end={busy ? <Spinner size="sm" /> : undefined}
            onClick={() => void download()}
          />
          <ListRow
            icon={CLIENT_ICONS.concern}
            title={copy.raise}
            onClick={() => {
              // The copy's refusal would read as the concern's.
              setIsFailed(false);
              setIsWriting(true);
            }}
          />
        </ListRows>
        {isFailed && <Refusal said={copy.failed} />}
        {grievances.length > 0 && (
          <ul className={styles.concerns} aria-label={copy.concerns}>
            {grievances.map((grievance) => (
              <Concern key={grievance.id} grievance={grievance} />
            ))}
          </ul>
        )}
      </div>
      {isWriting && (
        <ConcernSheet
          {...{ answerDays, read }}
          onClose={() => {
            setIsWriting(false);
          }}
        />
      )}
    </Card>
  );
}
