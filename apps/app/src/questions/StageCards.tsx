// The hair loss stages to choose from (./QuestionsScreen.tsx): a photograph each, and one for a client who is not sure.

import { ChoiceCard } from "@maneman/ui/ChoiceCard";
import type { ClientStage } from "@rules/policy/hair-profile.ts";
import { useId } from "react";
import { questions as copy } from "../content.ts";
import stage3 from "./stage-3.jpg";
import stage4 from "./stage-4.jpg";
import stage5 from "./stage-5.jpg";
import stage6 from "./stage-6.jpg";
import stage7 from "./stage-7.jpg";
import styles from "./questions.module.css";

const PHOTOS: readonly (readonly [ClientStage, string])[] = [
  ["III", stage3],
  ["IV", stage4],
  ["V", stage5],
  ["VI", stage6],
  ["VII", stage7],
];

/** The stage chosen, or that they are not sure; null before either. */
export type StageChoice = ClientStage | "not_sure" | null;

export function StageCards({ chosen, onChoose }: { chosen: StageChoice; onChoose: (stage: StageChoice) => void }) {
  const titleId = useId();
  return (
    <section className={styles.stageQuestion}>
      <h2 className={styles.question} id={titleId}>
        {copy.stage}
      </h2>
      <div className={styles.stages} role="radiogroup" aria-labelledby={titleId}>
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
              <span className={styles.stage}>{copy.stageName(stage)}</span>
              <span className={styles.name}>{copy.stages[stage]}</span>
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
          <span className={styles.stage}>{copy.notSure}</span>
        </ChoiceCard>
      </div>
    </section>
  );
}
