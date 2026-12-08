// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md), each only where we do not have the
// answer: the client's hair loss stage, the remedies they have tried, and their skin conditions and allergies. With
// nothing to ask, as a message's link opened late finds, it is Home.

import { Button } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
import { EmptyState } from "@maneman/ui/EmptyState";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import { useFocusOnMount } from "@maneman/ui/useFocusOnMount";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { WordsField } from "@maneman/ui/WordsField";
import { toggleRemedy } from "@maneman/web-kit/hair-profile";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { SKIN_AND_ALLERGIES_MAX, REMEDIES, type Remedy } from "@rules/policy/hair-profile.ts";
import { useEffect, useId, useState } from "react";
import { api, type Me } from "../api.ts";
import { missing, profile, questions as copy, titles } from "../content.ts";
import { Shell } from "../frame/Shell.tsx";
import { questionsOf } from "../lib/counts.ts";
import { go, redirect } from "../route.ts";
import { useSession } from "../session.ts";
import { StageCards, type StageChoice } from "./StageCards.tsx";
import styles from "./questions.module.css";

type Asked = NonNullable<Me["questions"]>;

const header = { kind: "back", title: titles.questions, to: "/", label: profile.back } as const;

function Home() {
  useEffect(() => {
    redirect("/");
  }, []);
  return null;
}

function Remedies({
  chosen,
  onChange,
}: {
  chosen: readonly Remedy[];
  onChange: (remedies: readonly Remedy[]) => void;
}) {
  const titleId = useId();
  return (
    <section>
      <h2 className={styles.question} id={titleId}>
        {copy.remedies}
      </h2>
      <div className={styles.chips} role="group" aria-labelledby={titleId}>
        {REMEDIES.map((remedy) => (
          <ToggleButton
            key={remedy}
            filled
            pressed={chosen.includes(remedy)}
            onClick={() => {
              onChange(toggleRemedy(chosen, remedy));
            }}
          >
            {copy.remedyNames[remedy]}
          </ToggleButton>
        ))}
      </div>
    </section>
  );
}

/** Sent: the line that says so takes the keyboard, where Send was. */
function Sent() {
  const line = useFocusOnMount<HTMLDivElement>();
  return (
    <Shell
      header={header}
      tab={null}
      footer={
        <Button
          variant="primary"
          size="action"
          className={styles.send}
          onClick={() => {
            go("/");
          }}
        >
          {copy.done}
        </Button>
      }
    >
      <div ref={line} className={styles.sent} tabIndex={-1}>
        <EmptyState look="page" lines={copy.sent} />
      </div>
    </Shell>
  );
}

function Questions({ asked, onSent }: { asked: Asked; onSent: () => void }) {
  const { refresh } = useSession();
  const [stage, setStage] = useState<StageChoice>(null);
  const [remedies, setRemedies] = useState<readonly Remedy[]>([]);
  const [skin, setSkin] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const needsStage = asked.stage && stage === null;
  const needsRemedies = asked.remedies && remedies.length === 0;
  const waiting = needsStage || needsRemedies ? missing.questions(needsStage, needsRemedies) : null;

  const send = () =>
    once(async () => {
      setFailed(false);
      const answer = await api.answerHairQuestions({
        norwood_stage: stage === "not_sure" ? null : stage,
        remedies: [...remedies],
        skin_and_allergies: skin.trim() === "" ? null : skin.trim(),
      });
      if (!answer.ok) {
        setFailed(true);
        return;
      }
      onSent();
      refresh();
    });

  return (
    <Shell
      header={header}
      tab={null}
      footer={
        <>
          {failed && (
            <p className={styles.problem} role="alert">
              {copy.failed}
            </p>
          )}
          <Button
            variant="primary"
            size="action"
            className={styles.send}
            disabled={waiting !== null || busy}
            aria-describedby={describedBy("questions-missing", waiting !== null)}
            onClick={() => void send()}
          >
            {busy ? copy.sending : copy.send}
          </Button>
          <Missing id="questions-missing" what={waiting} className={styles.footerLine} />
        </>
      }
    >
      {/* Their health: nothing pressed or typed here is in a recording (docs/decisions/0365-posthog.md). */}
      <div className={classes(styles.page, NOT_RECORDED)}>
        {asked.stage && <StageCards chosen={stage} onChoose={setStage} />}
        {asked.remedies && <Remedies chosen={remedies} onChange={setRemedies} />}
        {asked.skin && (
          <WordsField label={copy.skin} text={skin} max={SKIN_AND_ALLERGIES_MAX} optional onText={setSkin} />
        )}
      </div>
    </Shell>
  );
}

export function QuestionsScreen() {
  const { me } = useSession();
  // As they stood when the page opened: Home read again meanwhile must not take it away half filled in.
  const [asked] = useState(questionsOf(me));
  const [sent, setSent] = useState(false);
  if (sent) return <Sent />;
  if (asked === null) return <Home />;
  return (
    <Questions
      asked={asked}
      onSent={() => {
        setSent(true);
      }}
    />
  );
}
