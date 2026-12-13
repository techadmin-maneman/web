// The questions a booking asks before its visit (docs/decisions/0395-the-questions-once-booked.md), opened from its
// confirmation (./Done.tsx) in the flow's frame: the client app's own, sent with the token the booking's answer
// carried. Send is always there to press, as each of /book's steps keeps its button, and marks what it waits for. A token
// too old to take them is a page left open for a day, so the app asks them instead.

import { HairQuestions } from "@maneman/ui/HairQuestions";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { hiddenOnPhoneLook } from "@maneman/ui/VisuallyHidden";
import { answersSent, unanswered, type HairAnswers } from "@maneman/web-kit/hair-questions";
import { useEffect, useRef, useState } from "preact/hooks";
import { referral } from "../../content/referral.ts";
import { answerHairQuestions } from "../../lib/api.ts";
import { clientAppOrigin } from "../../lib/app-link.ts";
import { ENVIRONMENT } from "../../lib/build.ts";
import { LegalLinks } from "../LegalLinks.tsx";
import { focusInSight } from "../useInvalidFocus.ts";
import { Send } from "./fields.tsx";
import { FlowSteps, FlowTop } from "./FlowFrame.tsx";
import type { BookedQuestions } from "./outcomes.ts";
import styles from "./questions.module.css";

const copy = referral.questions;

/** Takes the keyboard to the first question marked, with what it is told in sight, each time Send marks any. */
function useFirstMissed(form: { readonly current: HTMLFormElement | null }, presses: number): void {
  useEffect(() => {
    if (presses === 0) return;
    const told = form.current?.querySelector<HTMLElement>("[data-missed]");
    const choice = told?.closest("section")?.querySelector<HTMLElement>("input, button");
    if (told && choice) focusInSight(choice, told);
  }, [form, presses]);
}

export function Questions(props: {
  asked: BookedQuestions;
  answers: HairAnswers;
  heading: { current: HTMLHeadingElement | null };
  onAnswers: (answers: HairAnswers) => void;
  onBack: () => void;
  onSent: () => void;
}) {
  const { asked, answers } = props;
  const form = useRef<HTMLFormElement>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** How often Send was pressed with a question unanswered: from the first, each still unanswered is marked. */
  const [early, setEarly] = useState(0);
  const [sending, once] = useOneAtATime();
  useFirstMissed(form, early);
  const left = unanswered(asked, answers);

  const send = () =>
    once(async () => {
      const sent = await answerHairQuestions({ token: asked.token, ...answersSent(answers) });
      const app = clientAppOrigin(ENVIRONMENT);
      if (sent.ok) props.onSent();
      else if (sent.code === "not_found" && app !== null) window.location.assign(`${app}/questions`);
      else setFailure(copy.failed);
    });

  const press = (event: Event) => {
    event.preventDefault();
    setFailure(null);
    if (left.stage || left.remedies) setEarly((presses) => presses + 1);
    else void send();
  };

  return (
    <section>
      <FlowTop onBack={props.onBack} title={copy.title} />
      <div class={styles.inner}>
        <FlowSteps at={null} onBack={props.onBack} />
        <h1 ref={props.heading} tabIndex={-1} class={`${styles.title ?? ""} ${hiddenOnPhoneLook ?? ""}`}>
          {copy.title}
        </h1>
        <form ref={form} noValidate onSubmit={press}>
          <HairQuestions
            className={styles.questions}
            asked={asked}
            answers={answers}
            words={copy}
            missed={{
              stage: early > 0 && left.stage ? copy.missed.stage : null,
              remedies: early > 0 && left.remedies ? copy.missed.remedies : null,
            }}
            onAnswers={props.onAnswers}
          />
          <Send failure={failure} marked={0} sending={sending} label={copy.send} sendingLabel={copy.sending} />
        </form>
        <LegalLinks alone={styles.legal} />
      </div>
    </section>
  );
}
