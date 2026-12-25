// Publishing the site's words from the Words page (docs/decisions/0127-publishing-the-words.md): when the site was
// last published, and the check before the next publish, which says how many lines changed since and when the site
// shows them. Only its second press publishes.

import { Note } from "@maneman/ui/Note";
import { Notice } from "@maneman/ui/Notice";
import { indiaDate } from "@maneman/web-kit/dates";
import { errorText, type Failure } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { type WordsPublish } from "../api.ts";
import { CheckPanel } from "@maneman/ui/CheckPanel";
import { words as copy } from "../content/words.ts";
import form from "@maneman/ui/forms.module.css";
import { Refusal } from "@maneman/ui/Refusal";
import { plainDay } from "@maneman/web-kit/plain-date";
import { wordsApi } from "./words-api.ts";

const { publish } = copy;

/** When the site's words were last published, and by whom: a person by their e-mail, a deploy as automatic. */
function lastLine(published: WordsPublish | null): string {
  if (published === null) return publish.never;
  const day = plainDay(indiaDate(published.at));
  return published.by.includes("@") ? publish.last(day, published.by) : publish.lastAutomatic(day);
}

/** When the site's words were last published, and how many changes wait for the next, said once. */
export function LastPublished({ published, unpublished }: { published: WordsPublish | null; unpublished: number }) {
  if (unpublished === 0) return <Note>{lastLine(published)}</Note>;
  const waiting = publish.waiting(unpublished);
  // Changes not yet on the site, in a notice on the warm wash, as the redesign draws them.
  return (
    <Notice tone="warning" icon="info">
      {published === null ? waiting : `${waiting} ${lastLine(published)}`}
    </Notice>
  );
}

/** The check before a publish: the lines changed since the last, and when this environment's site shows them. */
export function PublishCheck(props: {
  readonly unpublished: number;
  readonly onDone: (published: WordsPublish) => void;
  readonly onBack: () => void;
}) {
  const [step, setStep] = useState<"checking" | "sending" | Failure>("checking");
  const send = async () => {
    setStep("sending");
    const answer = await wordsApi.publishWords();
    if (!answer.ok) {
      setStep({ code: answer.code, fields: answer.fields });
      return;
    }
    props.onDone(answer.body.published);
  };
  const when = import.meta.env.MM_ENV === "production" ? publish.production : publish.staging;
  return (
    <>
      <CheckPanel
        question={publish.title}
        lines={props.unpublished === 0 ? [publish.none] : [publish.changed(props.unpublished), when]}
        busy={step === "sending"}
        ready={props.unpublished > 0}
        onSend={() => void send()}
        onBack={props.onBack}
      />
      {typeof step === "object" && <Refusal className={form.error} said={errorText(copy.errors, step)} />}
    </>
  );
}
