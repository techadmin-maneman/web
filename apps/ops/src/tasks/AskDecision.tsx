// Call and Don't call (./AskStep.tsx): the first answer stands, so one pressed too late says who was first and what
// they chose, or why nobody is asked any more, where the two were.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { Refusal } from "@maneman/ui/Refusal";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { errorText } from "@maneman/web-kit/refusal";
import { useState } from "react";
import { callAsks as copy } from "../content/call-asks.ts";
import { goOnFrom } from "../lib/go-on-from.ts";
import { staffName, whoWords } from "../lib/who.ts";
import type { AskStands, AskStepProps } from "./AskStep.tsx";
import { tasksApi } from "./tasks-api.ts";
import shared from "./tasks.module.css";

type Answer = "call" | "dont_call";

/** Who was first by `name`, and what they chose; or why there was nothing left to decide. */
function whyLate({ outcome, decided_by: by }: AskStands, me: string | null, name: (email: string) => string): string {
  if (outcome !== "call" && outcome !== "dont_call") return copy.ended[outcome];
  return copy.first(by === me ? copy.you : name(by ?? ""), outcome);
}

const fullName = (email: string) => staffName(whoWords(email));
/** As the Assigned column has them. */
const firstName = (email: string) =>
  email.includes("@") ? (staffName(email).split(" ")[0] ?? email) : fullName(email);

/** Why it was too late: a line on a row, which keeps its height; a notice in the drawer. */
export function Late({ stands, me, inDrawer }: { stands: AskStands; me: string | null; inDrawer: boolean }) {
  if (inDrawer)
    return (
      <div role="status">
        <Notice>{whyLate(stands, me, fullName)}</Notice>
      </div>
    );
  return (
    <span className={shared.asked}>
      <InlineMessage tone="error" inline className={shared.askedWords}>
        {whyLate(stands, me, firstName)}
      </InlineMessage>
    </span>
  );
}

/** Hands the keyboard on once the buttons pressed have gone: to their drawer, or to what opens their row. */
function goOnFromAnswers(): void {
  const row = document.activeElement?.closest("tr, li");
  goOnFrom(
    () =>
      document.querySelector<HTMLElement>("dialog[open]") ??
      row?.querySelector<HTMLElement>("th button, a, button") ??
      document.getElementById("content"),
  );
}

export function AskDecision(props: AskStepProps) {
  const { task, subject, me, asked, onDecided, inDrawer = false, beside = false } = props;
  const [busy, once] = useOneAtATime();
  const [refused, setRefused] = useState<string | null>(null);
  if (asked.stands !== null) return <Late stands={asked.stands} me={me} inDrawer={inDrawer} />;
  const decide = (decision: Answer) => () =>
    void once(async () => {
      setRefused(null);
      const late = (stands: AskStands) => {
        goOnFromAnswers();
        asked.onStands(stands);
      };
      const answer = await tasksApi.decideAsk(task.id, decision);
      // Before who is signed in is read, an answer that stands as pressed is taken as theirs.
      if (answer.ok && answer.body.outcome === decision && (me === null || answer.body.decided_by === me)) onDecided();
      else if (answer.ok) late(answer.body);
      else if (answer.code === "not_found") late({ outcome: "let_go", decided_by: null });
      else setRefused(errorText(copy.errors, answer));
    });
  const why = refused !== null && <Refusal said={refused} inline className={shared.askedWords} />;
  if (inDrawer)
    return (
      <div className={shared.cardActions}>
        <Button icon={ACTION_ICONS.circleCheck} variant="primary" size="small" disabled={busy} onClick={decide("call")}>
          {copy.call}
        </Button>
        <Button
          icon={ACTION_ICONS.circleX}
          variant="outline"
          size="small"
          disabled={busy}
          onClick={decide("dont_call")}
        >
          {copy.dontCall}
        </Button>
        {why}
      </div>
    );
  return (
    <span className={beside ? shared.askedBeside : shared.asked}>
      {why}
      <RowButton
        icon={ACTION_ICONS.circleCheck}
        aria-label={copy.callLabel(subject)}
        disabled={busy}
        onClick={decide("call")}
      >
        {copy.call}
      </RowButton>
      <RowButton
        icon={ACTION_ICONS.circleX}
        aria-label={copy.dontCallLabel(subject)}
        disabled={busy}
        onClick={decide("dont_call")}
      >
        {copy.dontCall}
      </RowButton>
    </span>
  );
}
