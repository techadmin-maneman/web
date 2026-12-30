// What a client can do about their report (./IssueScreen.tsx): while it is open, add an update or a photograph, or say
// it is sorted; once resolved, reopen it with what is happening now. Each lands in the same log, which is read again.

import { Button } from "@maneman/ui/Button";
import { PhotoPick } from "@maneman/ui/PhotoPick";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { Field, TextArea } from "@maneman/ui/Field";
import { during } from "@maneman/web-kit/mid-act";
import { PROBLEM_MAX_CHARS, PROBLEM_PHOTOS_MAX } from "@rules/policy/problems.ts";
import { useState } from "react";
import { api, type Issue } from "../api.ts";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { useMissing } from "@maneman/ui/useMissing";
import { SAID } from "@maneman/ui/words";
import { issues, missing } from "../content.ts";
import { small } from "./RaisePhotos.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./issue.module.css";

type Answer = { readonly ok: true } | { readonly ok: false; readonly code: string };

/** Why an update, a reopening or a photo did not go through, as the client is told it. */
function refusal(code: string | null): string {
  const copy = issues.page;
  if (code === "rate_limited") return copy.limited;
  if (code === "photos_full") return copy.photosFull;
  return code === "unread" ? copy.photoUnread : copy.failed;
}

/** The photo made small enough to send; null for one the browser cannot read. */
const readable = (file: File): Promise<Blob | null> => small(file).catch(() => null);

/**
 * A photo added now: the raise's "a photo didn't upload", carried in the address (?photos=failed), goes from it, and so
 * from the page, which is read again.
 */
const photoAdded = (onChanged: () => void) => () => {
  window.history.replaceState(window.history.state, "", window.location.pathname);
  onChanged();
};

/** A photograph sent to the report as soon as it is picked. */
function AddPhoto(props: { reference: string; onSent: () => void }) {
  const [busy, once] = useOneAtATime();
  const [problem, setProblem] = useState<string | null>(null);
  const send = (file: File | undefined) =>
    once(async () => {
      if (file === undefined) return;
      setProblem(null);
      const sent = await during("keeping", async () => {
        const photo = await readable(file);
        return photo === null ? "unread" : api.problemPhoto(props.reference, photo).catch(() => null);
      });
      if (sent === "unread") setProblem(refusal("unread"));
      else if (sent?.ok === true) props.onSent();
      else setProblem(refusal(sent?.code ?? null));
    });
  return (
    <>
      <PhotoPick look="words" label={issues.page.addPhoto} disabled={busy} onPick={(files) => void send(files[0])}>
        {issues.page.addPhoto}
      </PhotoPick>
      {problem !== null && <InlineMessage tone="error">{problem}</InlineMessage>}
    </>
  );
}

/** A report Care resolved: the way to say it is happening again. */
function Resolved({ onReopen }: { onReopen: () => void }) {
  return (
    <div className={styles.actions}>
      <Button variant="secondary" size="action" onClick={onReopen}>
        {issues.page.again}
      </Button>
    </div>
  );
}

/** Send the words, or reopen with them; and, while open, say it is sorted. */
function Buttons(props: {
  reopening: boolean;
  busy: boolean;
  needs: ReturnType<typeof useMissing>;
  onSend: () => void;
  onSorted: () => void;
}) {
  const copy = issues.page;
  const pressed = usePressed(props.busy);
  const send = pressed("send", props.onSend);
  return (
    <div className={styles.buttons}>
      <Button variant="primary" size="action" {...send} onClick={props.needs.press(send.onClick)}>
        {props.reopening ? copy.reopen : copy.send}
      </Button>
      {!props.reopening && (
        <Button variant="secondary" size="action" {...pressed("sorted", props.onSorted)}>
          {copy.sorted}
        </Button>
      )}
    </div>
  );
}

export function IssueActions({
  issue,
  reference,
  onChanged,
}: {
  issue: Issue;
  reference: string;
  onChanged: () => void;
}) {
  const copy = issues.page;
  const [text, setText] = useState("");
  const [reopening, setReopening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const act = (call: () => Promise<Answer>, said?: string) =>
    once(async () => {
      setProblem(null);
      const answer = await call();
      if (!answer.ok) {
        setProblem(refusal(answer.code));
        return;
      }
      // What was typed since is not what was sent.
      setText((now) => (now === text ? "" : now));
      setReopening(false);
      onChanged();
      if (said !== undefined) say({ words: said });
    });
  const words = text.trim();
  const wanted = reopening ? missing.reopenWords : missing.updateWords;
  const needs = useMissing({ words: words === "" ? wanted : null });
  if (issue.state === "resolved" && !reopening)
    return (
      <Resolved
        onReopen={() => {
          setReopening(true);
        }}
      />
    );
  return (
    <div className={styles.actions}>
      {issue.photos > 0 && <p className={typeLook("secondary", styles.raised)}>{copy.photos(issue.photos)}</p>}
      {!reopening && issue.photos < PROBLEM_PHOTOS_MAX && (
        <AddPhoto reference={reference} onSent={photoAdded(onChanged)} />
      )}
      <Field label={reopening ? copy.againLabel : copy.update} error={needs.at("words")}>
        {(control) => (
          <TextArea
            {...control}
            count
            required
            maxLength={PROBLEM_MAX_CHARS}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
        )}
      </Field>
      {problem !== null && <Refusal said={problem} />}
      <Buttons
        reopening={reopening}
        busy={busy}
        needs={needs}
        onSend={() =>
          void (reopening
            ? act(() => api.reopenProblem(reference, words))
            : act(() => api.updateProblem(reference, words), SAID.added))
        }
        onSorted={() => void act(() => api.problemSorted(reference))}
      />
    </div>
  );
}
