// Raising an issue (design/client-redesign, the raise screen; docs/decisions/0259-the-issue-log.md): what it is about,
// what is happening in the client's words, up to three photographs, and the visit it is about, if one. Sent, it opens
// on its own page in the log, its photographs following it there. From the press of Send to its answer the form is held, so
// what goes is what was pressed with. A link may name the category or the visit, as a
// visit's page does: ?about=fit_guarantee&visit=<id>.

import { Button } from "@maneman/ui/Button";
import { Card } from "@maneman/ui/Card";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { ToggleGroup } from "@maneman/ui/ToggleGroup";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { Field, TextArea } from "@maneman/ui/Field";
import { PROBLEM_MAX_CHARS } from "@rules/policy/problems.ts";
import { useState, type SyntheticEvent } from "react";
import { pressedBy, type ProblemAbout } from "../api.ts";
import { Refusal } from "@maneman/ui/Refusal";
import { useMissing } from "@maneman/ui/useMissing";
import { Marked } from "../frame/Marked.tsx";
import { ISSUE_CATEGORIES, issues, missing, profile, titles } from "../content.ts";
import { say } from "@maneman/ui/say";
import { during } from "@maneman/web-kit/mid-act";
import { Shell } from "../frame/Shell.tsx";
import { redirect } from "../route.ts";
import { careHoursOf } from "../lib/counts.ts";
import { useStillDrawn } from "../lib/still-drawn.ts";
import { useSession } from "../session.ts";
import { fileReport, saidOfPhotos } from "./file-report.ts";
import { RaisePhotos } from "./RaisePhotos.tsx";
import { RaiseVisit } from "./RaiseVisit.tsx";
import { useReportPhotos } from "./useReportPhotos.ts";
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
    <Card as="section" labelledBy="about">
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
    </Card>
  );
}

interface Asked {
  readonly about: Category | null;
  readonly visit: string | null;
  readonly text: string;
}

/** Sends what Send was pressed with, and says what became of it: here, or in a message once the page is left. */
function useSend(pressedWith: Asked, photos: ReturnType<typeof useReportPhotos>, onNoVisit: () => void) {
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, once] = useOneAtATime();
  const stillDrawn = useStillDrawn();
  const send = () =>
    once(() =>
      during("keeping", async () => {
        const { about, visit, text } = pressedWith;
        if (about === null) return;
        const isTheirs = pressedBy();
        const read = await photos.allRead();
        if (!isTheirs()) return;
        const sent = read.filter((photo) => photo !== null);
        const isUnread = sent.length < read.length;
        // What could not be read is said beneath the photographs; with the page left, nobody is there to pick another.
        if (isUnread && stillDrawn.current) return;
        const answer = await fileReport({ about, visit, text }, sent);
        if (answer.is === "left") return;
        if (answer.is === "not filed") {
          if (!stillDrawn.current) {
            say({ words: answer.words, tone: "failed" });
            return;
          }
          setProblem(answer.words);
          if (answer.isNoVisit) onNoVisit();
          return;
        }
        const { reference, photosLost } = answer;
        if (stillDrawn.current) {
          // In the form's place, so Back never returns to it empty.
          redirect(`/visits/issues/${reference}${photosLost > 0 ? `?photos=${String(sent.length)}` : ""}`);
          return;
        }
        const words = photosLost > 0 ? await saidOfPhotos(reference, sent.length) : null;
        if (words !== null || isUnread) say({ words: words ?? issues.raise.photoUnread, tone: "failed" });
      }),
    );
  return { send, busy, problem, setProblem };
}

export function RaiseScreen() {
  const { me } = useSession();
  const [preset] = useState(named);
  const [about, setAbout] = useState<Category | null>(preset.about);
  const [text, setText] = useState("");
  const photos = useReportPhotos();
  const [visit, setVisit] = useState<string | null>(preset.visit);
  const copy = issues.raise;
  const { send, busy, problem, setProblem } = useSend({ about, visit, text: text.trim() }, photos, () => {
    setVisit(null);
  });
  const support = profile.support;
  const needs = useMissing({
    about: about === null ? missing.raise.about : null,
    text: text.trim() === "" ? missing.raise.words : null,
  });
  const press = (event: SyntheticEvent) => {
    setProblem(null);
    // Safari gives a button pressed no focus, and the form about to be held lets go of its own.
    if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
    needs.press(send)(event);
  };
  const hours = careHoursOf(me);
  return (
    <Shell
      header={{ kind: "back", title: titles.raise, to: "/visits/issues" }}
      tab={null}
      ground="page"
      footer={<SendFoot busy={busy} refused={problem} onSend={press} />}
    >
      <div className={styles.page} inert={busy}>
        <About chosen={about} missed={needs.at("about")} onChoose={setAbout} />
        <Card>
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
        </Card>
        <RaisePhotos photos={photos} />
        <RaiseVisit linked={preset.visit} chosen={visit} onChoose={setVisit} />
        {hours !== null && (
          <p className={typeLook("caption", styles.note)}>
            {copy.note(support.within(hours.first_reply), support.hours(hours.opens_minute, hours.closes_minute))}
          </p>
        )}
      </div>
    </Shell>
  );
}
