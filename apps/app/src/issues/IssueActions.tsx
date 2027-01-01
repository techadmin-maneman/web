// What a client can do about their report (./IssueScreen.tsx): while it is open, add an update or a photograph, or say
// it is sorted; once resolved, reopen it with what is happening now. Each lands in the same log, which is read again.

import { Button } from "@maneman/ui/Button";
import { PhotoPick } from "@maneman/ui/PhotoPick";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { usePressed } from "@maneman/ui/usePressed";
import { Field, TextArea } from "@maneman/ui/Field";
import { during } from "@maneman/web-kit/mid-act";
import { PROBLEM_MAX_CHARS, PROBLEM_PHOTOS_MAX } from "@rules/policy/problems.ts";
import { useEffect, useState } from "react";
import { api, pressedBy, type Issue } from "../api.ts";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Refusal } from "@maneman/ui/Refusal";
import { say } from "@maneman/ui/say";
import { useMissing } from "@maneman/ui/useMissing";
import { SAID } from "@maneman/ui/words";
import { booking, issues, missing } from "../content.ts";
import { useStillDrawn } from "../lib/still-drawn.ts";
import { addOnce, inTurn, sortOnce, underWay, type Acted } from "./sent-once.ts";
import { readable } from "./small-photo.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./issue.module.css";

/** Why an act did not go through, as the client is told it. */
function refusal(code: string | null): string {
  const copy = issues.page;
  if (code === "rate_limited") return copy.limited;
  return code === "photos_full" ? copy.photosFull : copy.failed;
}

/** What is said of an act that is not done: refused, or sent and nobody can say what became of it. */
const saidOf = (came: "refused" | "unknown", code: string | null): string =>
  came === "unknown" ? booking.notChecked : refusal(code);

/** A report Care resolved: the way to say it is happening again. */
function Resolved({ onReopen }: { onReopen: () => void }) {
  return (
    <Button variant="secondary" size="action" onClick={onReopen}>
      {issues.page.again}
    </Button>
  );
}

/** Send the words, or reopen with them; and, while open, say it is sorted. */
function Buttons(props: {
  canSort: boolean;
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
      {props.canSort && (
        <Button variant="secondary" size="action" {...pressed("sorted", props.onSorted)}>
          {copy.sorted}
        </Button>
      )}
    </div>
  );
}

/** What has been said of the last act, and which it was of, so it stands where that act's button does, or did. */
interface Problem {
  readonly of: "photo" | "words";
  readonly words: string;
}

/**
 * The acts on a report, one at a time, each known to be done before it is said to be. They are kept here, above their
 * buttons: a read that takes one away, as it finds the report settled, takes nothing said of it. One that a page since
 * left began is waited for here too, and the report read again after it.
 */
function useActs(issue: Issue, reference: string, onChanged: () => void) {
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, once] = useOneAtATime();
  const stillDrawn = useStillDrawn();
  useEffect(() => {
    const begun = underWay(reference);
    // One of this page's own holds `once` already.
    if (begun !== null)
      void once(async () => {
        await begun;
        if (stillDrawn.current) onChanged();
      });
  });
  const act = (of: Problem["of"], call: () => Promise<Acted | null>, done: () => void) =>
    once(() =>
      inTurn(reference, async () => {
        setProblem(null);
        const isTheirs = pressedBy();
        const acted = await call();
        if (!isTheirs() || acted?.came === "left") return;
        if (acted?.came === "done") {
          done();
          onChanged();
          return;
        }
        const words = acted === null ? issues.page.photoUnread : saidOf(acted.came, acted.code);
        if (stillDrawn.current) setProblem({ of, words });
        else say({ words, tone: "failed" });
      }),
    );
  const add = (words: string, send: () => ReturnType<typeof api.updateProblem>, done: () => void) =>
    act("words", () => addOnce({ shown: issue, reference }, words, send), done);
  const addPhoto = (file: File | undefined) => {
    if (file === undefined) return;
    void act(
      "photo",
      () =>
        during("keeping", async () => {
          const isTheirs = pressedBy();
          const photo = await readable(file);
          if (photo === null) return null;
          if (!isTheirs()) return { came: "left", code: null };
          return addOnce({ shown: issue, reference }, photo, () => api.problemPhoto(reference, photo));
        }),
      () => undefined,
    );
  };
  const sort = (done: () => void) => act("words", () => sortOnce(reference), done);
  return { problem, busy, add, addPhoto, sort };
}

/** A photograph sent to the report as soon as it is picked. */
function AddPhoto(props: { busy: boolean; onPick: (file: File | undefined) => void }) {
  return (
    <PhotoPick
      look="button"
      label={issues.page.addPhoto}
      disabled={props.busy}
      onPick={(files) => {
        props.onPick(files[0]);
      }}
    >
      {issues.page.addPhoto}
    </PhotoPick>
  );
}

function Words(props: { label: string; error: string | null; value: string; onChange: (typed: string) => void }) {
  return (
    <Field label={props.label} error={props.error}>
      {(control) => (
        <TextArea
          {...control}
          count
          required
          maxLength={PROBLEM_MAX_CHARS}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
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
  /** Words begun, so the box stays though we settle the report meanwhile; sent, they open it again. */
  const [isBegun, setIsBegun] = useState(false);
  const [reopening, setReopening] = useState(false);
  const { problem, busy, add, addPhoto, sort } = useActs(issue, reference, onChanged);
  const words = text.trim();
  const needs = useMissing({ words: words === "" ? missing[reopening ? "reopenWords" : "updateWords"] : null });
  const isSettled = issue.state === "resolved";
  const done = () => {
    // What was typed since is not what was sent.
    setText((now) => (now === text ? "" : now));
    setIsBegun(false);
    setReopening(false);
  };
  const send = () =>
    void (reopening
      ? add(words, () => api.reopenProblem(reference, words), done)
      : add(
          words,
          () => api.updateProblem(reference, words),
          () => {
            done();
            say({ words: SAID.added });
          },
        ));
  const ofPhoto = problem?.of === "photo" && <InlineMessage tone="error">{problem.words}</InlineMessage>;
  const ofWords = problem?.of === "words" && <Refusal said={problem.words} />;
  if (isSettled && !reopening && !isBegun)
    return (
      <div className={styles.actions}>
        {ofPhoto}
        {ofWords}
        <Resolved
          onReopen={() => {
            setReopening(true);
          }}
        />
      </div>
    );
  return (
    <div className={styles.actions}>
      {issue.photos > 0 && <p className={typeLook("secondary", styles.raised)}>{copy.photos(issue.photos)}</p>}
      {!isSettled && issue.photos < PROBLEM_PHOTOS_MAX && <AddPhoto busy={busy} onPick={addPhoto} />}
      {ofPhoto}
      <Words
        label={reopening ? copy.againLabel : copy.update}
        error={needs.at("words")}
        value={text}
        onChange={(typed) => {
          setText(typed);
          setIsBegun(true);
        }}
      />
      {ofWords}
      <Buttons
        canSort={!isSettled}
        reopening={reopening}
        busy={busy}
        needs={needs}
        onSend={send}
        onSorted={() =>
          void sort(() => {
            done();
            say({ words: issues.sorted });
          })
        }
      />
    </div>
  );
}
