// The client's sign-off of a fit, on Home's card while the technician asks for it (design/client-redesign, the sign-off
// panel; docs/decisions/0254-client-signs-off-the-fit.md): today's after photos, the three checks, then signed, or what
// isn't right, which reaches the technician's phone for them to put right and ask again. Only ever in the client's own
// app. Each ask starts with nothing ticked: Home keys the panel by the ask.

import { Button } from "@maneman/ui/Button";
import { useAct } from "@maneman/ui/useAct";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Checkbox, Field, TextArea } from "@maneman/ui/Field";
import { clockOf } from "@maneman/web-kit/dates";
import { FLAG_MAX_CHARS } from "@rules/policy/sign-off.ts";
import { useState } from "react";
import { api, type VisitSummary } from "../api.ts";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { live, missing } from "../content.ts";
import { AfterPhotos } from "./AfterPhotos.tsx";
import { useSession } from "../session.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./live-card.module.css";

type Checks = { hairline: boolean; blend: boolean; secure: boolean };
type Answer = Parameters<typeof api.signOff>[1];
const CHECKS = ["hairline", "blend", "secure"] as const;

function Flagged({ technician, words }: { technician: string; words: string | null }) {
  const copy = live.signOff;
  return (
    <div className={styles.panel} data-ground="card">
      <h3 className={typeLook("card", styles.panelTitle)}>{copy.sent(technician)}</h3>
      {words !== null && <p className={typeLook("secondary", styles.panelLine)}>{`“${words}”`}</p>}
    </div>
  );
}

/** What isn't right, in the client's words, sent to the technician; or back to the checks. */
function NotRight(props: { technician: string; busy: boolean; onSend: (words: string) => void; onBack: () => void }) {
  const copy = live.signOff;
  const [words, setWords] = useState("");
  return (
    <>
      <Field label={copy.whatsWrong}>
        {(control) => (
          <TextArea
            {...control}
            count
            required
            maxLength={FLAG_MAX_CHARS}
            value={words}
            onChange={(event) => {
              setWords(event.target.value);
            }}
          />
        )}
      </Field>
      <Button
        variant="primary"
        size="action"
        busy={props.busy}
        disabled={words.trim() === ""}
        aria-describedby={describedBy("not-right-words", words.trim() === "")}
        onClick={() => {
          props.onSend(words.trim());
        }}
      >
        {copy.send(props.technician)}
      </Button>
      <Missing id="not-right-words" what={words.trim() === "" ? missing.notRightWords : null} />
      <Button variant="secondary" size="control" settling={props.busy} onClick={props.onBack}>
        {copy.cancel}
      </Button>
    </>
  );
}

export function SignOffPanel({ visit, technician }: { visit: VisitSummary; technician: string }) {
  const { me, refresh } = useSession();
  const copy = live.signOff;
  const [checks, setChecks] = useState<Checks>({ hairline: false, blend: false, secure: false });
  const [flagging, setFlagging] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const signOff = visit.sign_off;
  useAct("signOff", signOff?.state === "asked" && (busy || flagging || CHECKS.some((check) => checks[check])));
  if (signOff === null) return null;
  if (signOff.state === "flagged") return <Flagged technician={technician} words={signOff.flag_text} />;
  if (signOff.state !== "asked") return null;
  const allTicked = CHECKS.every((check) => checks[check]);
  const answer = (body: Answer) =>
    once(async () => {
      setFailed(false);
      const answered = await api.signOff(visit.id, body);
      setFailed(!answered.ok);
      if (answered.ok) refresh();
    });
  /** To what isn't right, or back to the checks: what the other was refused is not said there. */
  const turnTo = (flag: boolean) => () => {
    setFlagging(flag);
    setFailed(false);
  };
  return (
    <div className={styles.panel} data-ground="card">
      <h3 className={typeLook("card", styles.panelTitle)}>{copy.check(technician)}</h3>
      <AfterPhotos visitId={visit.id} />
      <div className={styles.checks}>
        {CHECKS.map((check) => (
          <Checkbox
            key={check}
            row
            label={copy.checks[check]}
            checked={checks[check]}
            onChange={() => {
              setChecks({ ...checks, [check]: !checks[check] });
            }}
          />
        ))}
      </div>
      {flagging ? (
        <NotRight
          technician={technician}
          busy={busy}
          onSend={(words) => void answer({ result: "flagged", checks, flag_text: words })}
          onBack={turnTo(false)}
        />
      ) : (
        <>
          <Button
            variant="primary"
            size="action"
            busy={busy}
            disabled={!allTicked}
            aria-describedby={describedBy("sign-off-checks", !allTicked)}
            onClick={() => void answer({ result: "signed", checks })}
          >
            {copy.happy}
          </Button>
          <Missing id="sign-off-checks" what={allTicked ? null : missing.signOffChecks} />
          <Button variant="secondary" size="control" settling={busy} onClick={turnTo(true)}>
            {copy.notRight}
          </Button>
        </>
      )}
      {visit.type === "first_fit" && (
        <p className={typeLook("caption", styles.panelNote)}>{copy.guarantee(me.guarantee_days)}</p>
      )}
      {failed && (
        <p className={typeLook("secondary", styles.problem)} role="alert">
          {copy.failed}
        </p>
      )}
    </div>
  );
}

/** "Signed off by you, 12:48 pm", once signed. */
export const signedLine = (visit: VisitSummary): string | null =>
  visit.sign_off?.state === "signed" && visit.sign_off.signed_at !== null
    ? live.signOff.signed(clockOf(visit.sign_off.signed_at))
    : null;
