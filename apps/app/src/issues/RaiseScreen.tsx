// Raising an issue (design/client-redesign, the raise screen; docs/decisions/0259-the-issue-log.md): what it is about,
// what is happening in the client's words, up to three photographs, and the visit it is about, if one. Sent, it opens
// on its own page in the log, its photographs following it there. A link may name the category or the visit, as a
// visit's page does: ?about=fit_guarantee&visit=<id>.

import { Button } from "@maneman/ui/Button";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Field, TextArea } from "@maneman/ui/Field";
import { PROBLEM_MAX_CHARS } from "@rules/policy/problems.ts";
import { useState, type SyntheticEvent } from "react";
import { api, type ProblemAbout } from "../api.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { Marked } from "../frame/Marked.tsx";
import { ISSUE_CATEGORIES, issues, missing, profile, titles } from "../content.ts";
import { say } from "@maneman/ui/say";
import { Shell } from "../frame/Shell.tsx";
import { redirect } from "../route.ts";
import { careHoursOf } from "../lib/counts.ts";
import { usage } from "../lib/usage.ts";
import { useStillDrawn } from "../lib/still-drawn.ts";
import { useSession } from "../session.ts";
import { RaisePhotos } from "./RaisePhotos.tsx";
import { RaiseVisit } from "./RaiseVisit.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./raise.module.css";

type Category = Exclude<ProblemAbout, "hair_system">;

const CATEGORIES = Object.entries(ISSUE_CATEGORIES) as [Category, string][];

/** The category and visit a link named, where it named one the app knows. */
function named(): { about: Category | null; visit: string | null } {
  const query = new URLSearchParams(window.location.search);
  const about = query.get("about");
  const known = CATEGORIES.find(([key]) => key === about);
  return { about: known === undefined ? null : known[0], visit: query.get("visit") };
}

/** The last report sent and the key it went with, until it is filed. */
let lastSent: { readonly sent: string; readonly key: string } | null = null;

/** The key a report goes with: the one it went with before where the same report is sent again, else a new one. */
function keyFor(report: unknown): string {
  const sent = JSON.stringify(report);
  if (lastSent?.sent !== sent) lastSent = { sent, key: crypto.randomUUID() };
  return lastSent.key;
}

/**
 * Sends the report under its key, so one sent again because its answer never came is answered as the first, not
 * filed twice; then each photograph. Its reference, and whether a photograph did not go; or why it was refused.
 */
async function sent(report: { about: Category; visit: string | null; text: string; photos: readonly Blob[] }) {
  const key = keyFor([report.about, report.visit, report.text]);
  const answer = await api.reportProblem({ about: report.about, visit_id: report.visit, text: report.text }, key);
  if (!answer.ok) return { refused: answer.status === 429 ? issues.raise.limited : issues.raise.failed };
  // Filed: the same words sent again are another report, under a key of their own.
  lastSent = null;
  usage({ name: "issue_reported" });
  const { reference } = answer.body;
  let photosFailed = false;
  for (const photo of report.photos) {
    if (!(await api.problemPhoto(reference, photo)).ok) photosFailed = true;
  }
  return { reference, photosFailed };
}

/** Send, and what it waits for beneath it. */
function SendFoot(props: { busy: boolean; refused: string | null; onSend: (event: SyntheticEvent) => void }) {
  const copy = issues.raise;
  return (
    <>
      {props.refused !== null && <Refusal said={props.refused} className={styles.refused} />}
      <Button
        variant="primary"
        size="action"
        className={styles.send}
        busy={props.busy}
        busyLabel={copy.sending}
        onClick={props.onSend}
      >
        {copy.send}
      </Button>
    </>
  );
}

/** What the report is about, one of a few. */
function About(props: { chosen: Category | null; missed: string | null; onChoose: (about: Category) => void }) {
  const { chosen, missed, onChoose } = props;
  return (
    <section aria-labelledby="about">
      <h2 className={typeLook("section", styles.question)} id="about">
        {issues.raise.about}
      </h2>
      <Marked words={missed}>
        <ToggleGroup className={styles.chips} labelledBy="about">
          {CATEGORIES.map(([key, words]) => (
            <ToggleButton
              key={key}
              pressed={chosen === key}
              onClick={() => {
                onChoose(key);
              }}
            >
              {words}
            </ToggleButton>
          ))}
        </ToggleGroup>
      </Marked>
    </section>
  );
}

export function RaiseScreen() {
  const { me } = useSession();
  const [preset] = useState(named);
  const [about, setAbout] = useState<Category | null>(preset.about);
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<readonly Blob[]>([]);
  const [visit, setVisit] = useState<string | null>(preset.visit);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const stillDrawn = useStillDrawn();
  const copy = issues.raise;
  const send = () =>
    once(async () => {
      if (about === null) return;
      const answer = await sent({ about, visit, text: text.trim(), photos });
      if (answer.refused !== undefined) {
        if (stillDrawn.current) setProblem(answer.refused);
        else say({ words: answer.refused, tone: "failed" });
      } else if (stillDrawn.current) {
        // In the form's place, so Back never returns to it empty.
        redirect(`/visits/issues/${answer.reference}${answer.photosFailed ? "?photos=failed" : ""}`);
      } else if (answer.photosFailed) say({ words: copy.photoFailed, tone: "failed" });
    });
  const support = profile.support;
  const needs = useMissing({
    about: about === null ? missing.raise.about : null,
    text: text.trim() === "" ? missing.raise.words : null,
  });
  const press = (event: SyntheticEvent) => {
    setProblem(null);
    needs.press(send)(event);
  };
  const hours = careHoursOf(me);
  return (
    <Shell
      header={{ kind: "back", title: titles.raise, to: "/visits/issues" }}
      tab={null}
      footer={<SendFoot busy={busy} refused={problem} onSend={press} />}
    >
      <div className={styles.page}>
        <About chosen={about} missed={needs.at("about")} onChoose={setAbout} />
        <Field label={copy.what} error={needs.at("text")}>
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
        <RaisePhotos photos={photos} onChange={setPhotos} />
        <RaiseVisit chosen={visit} onChoose={setVisit} />
        {hours !== null && (
          <p className={typeLook("caption", styles.note)}>
            {copy.note(support.within(hours.first_reply), support.hours(hours.opens_minute, hours.closes_minute))}
          </p>
        )}
      </div>
    </Shell>
  );
}
