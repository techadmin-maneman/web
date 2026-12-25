// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md), the client app's and the site's
// booked page's: the hair loss stage, a photograph each and one for a client who is not sure; the remedies tried, as
// chips; and their skin conditions and allergies, in their own words. Each is drawn only where it is asked, and the
// words are the surface's. They are their health: nothing pressed or typed here is in a recording
// (docs/decisions/0365-posthog.md).

import { Field, TextArea } from "./Field.tsx";
import stage3 from "@maneman/brand/stages/stage-3.jpg?url";
import stage4 from "@maneman/brand/stages/stage-4.jpg?url";
import stage5 from "@maneman/brand/stages/stage-5.jpg?url";
import stage6 from "@maneman/brand/stages/stage-6.jpg?url";
import stage7 from "@maneman/brand/stages/stage-7.jpg?url";
import { toggleRemedy } from "@maneman/web-kit/hair-profile";
import type { HairAnswers, HairQuestionWords, StageChoice } from "@maneman/web-kit/hair-questions";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import {
  REMEDIES,
  SKIN_AND_ALLERGIES_MAX,
  type ClientStage,
  type HairQuestions as Asked,
  type Remedy,
} from "@rules/policy/hair-profile.ts";
import { useId, type ReactNode } from "react";
import { ChoiceCard } from "./ChoiceCard.tsx";
import { classes } from "./classes.ts";
import { messageLook } from "./InlineMessage.tsx";
import { ToggleButton } from "./ToggleButton.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./hair-questions.module.css";

const PHOTOS: readonly (readonly [ClientStage, string])[] = [
  ["III", stage3],
  ["IV", stage4],
  ["V", stage5],
  ["VI", stage6],
  ["VII", stage7],
];

/** What a question sent without its answer is told, by question; null for one answered, or not sent yet. */
export interface Missed {
  readonly stage: string | null;
  readonly remedies: string | null;
}

/** A question's title, and beneath it what it is told once sent without an answer: a surface finds it by `data-missed`. */
function Question({ id, missed, children }: { id: string; missed: string | null; children: ReactNode }) {
  return (
    <div className={styles.question}>
      <h2 className={typeLook("section", styles.title)} id={id}>
        {children}
      </h2>
      {missed !== null && (
        <p className={messageLook({ tone: "error" })} id={`${id}-missed`} data-missed="">
          {missed}
        </p>
      )}
    </div>
  );
}

const describedBy = (id: string, missed: string | null) => (missed === null ? undefined : `${id}-missed`);

function StageCards(props: {
  words: HairQuestionWords;
  chosen: StageChoice;
  missed: string | null;
  onChoose: (stage: NonNullable<StageChoice>) => void;
}) {
  const { words, chosen, missed, onChoose } = props;
  const titleId = useId();
  return (
    <section className={styles.stageQuestion}>
      <Question id={titleId} missed={missed}>
        {words.stage}
      </Question>
      <div
        className={styles.stages}
        role="radiogroup"
        aria-labelledby={titleId}
        aria-describedby={describedBy(titleId, missed)}
        aria-invalid={missed === null ? undefined : true}
      >
        {PHOTOS.map(([stage, photo]) => (
          <ChoiceCard
            key={stage}
            name="stage"
            look="picture"
            checked={chosen === stage}
            onChange={() => {
              onChoose(stage);
            }}
          >
            <img className={styles.photo} src={photo} alt="" width={360} height={360} />
            <span className={styles.words}>
              <span className={typeLook("secondary", classes(strong, styles.stage))}>{words.stageName(stage)}</span>
              <span className={typeLook("caption", styles.name)}>{words.stages[stage]}</span>
            </span>
          </ChoiceCard>
        ))}
        <ChoiceCard
          name="stage"
          look="picture"
          checked={chosen === "not_sure"}
          className={styles.notSure}
          onChange={() => {
            onChoose("not_sure");
          }}
        >
          <span className={typeLook("secondary", classes(strong, styles.stage))}>{words.notSure}</span>
        </ChoiceCard>
      </div>
    </section>
  );
}

function Remedies(props: {
  words: HairQuestionWords;
  chosen: readonly Remedy[];
  missed: string | null;
  onChange: (remedies: readonly Remedy[]) => void;
}) {
  const { words, chosen, missed, onChange } = props;
  const titleId = useId();
  return (
    <section>
      <Question id={titleId} missed={missed}>
        {words.remedies}
      </Question>
      <div
        className={styles.chips}
        role="group"
        aria-labelledby={titleId}
        aria-describedby={describedBy(titleId, missed)}
      >
        {REMEDIES.map((remedy) => (
          <ToggleButton
            key={remedy}
            filled
            pressed={chosen.includes(remedy)}
            onClick={() => {
              onChange(toggleRemedy(chosen, remedy));
            }}
          >
            {words.remedyNames[remedy]}
          </ToggleButton>
        ))}
      </div>
    </section>
  );
}

const NONE_MISSED: Missed = { stage: null, remedies: null };

export function HairQuestions(props: {
  asked: Asked;
  answers: HairAnswers;
  words: HairQuestionWords;
  missed?: Missed;
  className?: string | undefined;
  onAnswers: (answers: HairAnswers) => void;
}) {
  const { asked, answers, words, missed = NONE_MISSED, onAnswers } = props;
  return (
    <div className={classes(styles.questions, props.className, NOT_RECORDED)}>
      {asked.stage && (
        <StageCards
          words={words}
          chosen={answers.stage}
          missed={missed.stage}
          onChoose={(stage) => {
            onAnswers({ ...answers, stage });
          }}
        />
      )}
      {asked.remedies && (
        <Remedies
          words={words}
          chosen={answers.remedies}
          missed={missed.remedies}
          onChange={(remedies) => {
            onAnswers({ ...answers, remedies });
          }}
        />
      )}
      {asked.skin && (
        <Field label={words.skin}>
          {(control) => (
            <TextArea
              {...control}
              count
              maxLength={SKIN_AND_ALLERGIES_MAX}
              value={answers.skin}
              onChange={(event) => {
                onAnswers({ ...answers, skin: event.target.value });
              }}
            />
          )}
        </Field>
      )}
    </div>
  );
}
