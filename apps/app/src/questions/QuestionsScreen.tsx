// The questions before a visit (docs/decisions/0385-the-questions-before-a-visit.md), each only where we do not have the
// answer: the hair patch they wear, where we are to service it; their hair loss stage, the remedies they have tried, and
// their skin conditions and allergies. With nothing to ask, as a message's link opened late finds, it is Home.

import { Button } from "@maneman/ui/Button";
import { HairQuestions } from "@maneman/ui/HairQuestions";
import { describedBy, Missing } from "@maneman/ui/Missing";
import { say } from "@maneman/ui/say";
import { useMissing } from "@maneman/ui/useMissing";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { answersSent, NO_ANSWERS, unanswered } from "@maneman/web-kit/hair-questions";
import { useEffect, useState } from "react";
import { api, type Me } from "../api.ts";
import { missing, questions as copy, titles } from "../content.ts";
import { Shell } from "../frame/Shell.tsx";
import { questionsOf } from "../lib/counts.ts";
import { useStillDrawn } from "../lib/still-drawn.ts";
import { leaveFor } from "../route.ts";
import { useSession } from "../session.ts";
import { NO_PATCH_ANSWERS, PatchQuestions, patchAnswersSent } from "./PatchQuestions.tsx";
import { typeLook } from "@maneman/ui/type";
import styles from "./questions.module.css";

type Asked = NonNullable<Me["questions"]>;

const header = { kind: "back", title: titles.questions, to: "/" } as const;

function Home() {
  useEffect(() => {
    leaveFor("/");
  }, []);
  return null;
}

function Questions({ asked }: { asked: Asked }) {
  const { refresh } = useSession();
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const [patch, setPatch] = useState(NO_PATCH_ANSWERS);
  // Not there in an answer of the API from before it was asked.
  const patchAsked = (asked as Partial<Asked>).hair_patch ?? null;
  const [failed, setFailed] = useState(false);
  const [busy, once] = useOneAtATime();
  const stillDrawn = useStillDrawn();
  // What is missing is said beside Send; a day typed that is none holds it too.
  const unread = useMissing({});
  const left = unanswered(asked, answers);
  const waiting = left.stage || left.remedies ? missing.questions(left.stage, left.remedies) : null;

  const send = () =>
    once(async () => {
      setFailed(false);
      const answer = await api.answerHairQuestions({
        ...answersSent(answers),
        ...(patchAsked === null ? {} : { hair_patch: patchAnswersSent(patch) }),
      });
      if (!answer.ok) {
        if (stillDrawn.current) setFailed(true);
        else say({ words: copy.failed, tone: "failed" });
        return;
      }
      say({ words: copy.sent[0] });
      refresh();
      if (stillDrawn.current) leaveFor("/");
    });

  return (
    <Shell
      header={header}
      tab={null}
      footer={
        <>
          {failed && (
            <p className={typeLook("secondary", styles.problem)} role="alert">
              {copy.failed}
            </p>
          )}
          <Button
            variant="primary"
            size="action"
            className={styles.send}
            busy={busy}
            busyLabel={copy.sending}
            disabled={waiting !== null}
            aria-describedby={describedBy("questions-missing", waiting !== null)}
            onClick={unread.press(send)}
          >
            {copy.send}
          </Button>
          <Missing id="questions-missing" what={waiting} className={styles.footerLine} />
        </>
      }
    >
      {patchAsked !== null && <PatchQuestions asked={patchAsked} answers={patch} onAnswers={setPatch} />}
      {(asked.stage || asked.remedies || asked.skin) && (
        <HairQuestions className={styles.page} asked={asked} answers={answers} words={copy} onAnswers={setAnswers} />
      )}
    </Shell>
  );
}

export function QuestionsScreen() {
  const { me } = useSession();
  // As they stood when the page opened: Home read again meanwhile must not take it away half filled in.
  const [asked] = useState(questionsOf(me));
  if (asked === null) return <Home />;
  return <Questions asked={asked} />;
}
