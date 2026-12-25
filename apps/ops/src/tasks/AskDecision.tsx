// Call and Don't call (./AskStep.tsx): the first answer stands, so one pressed too late says who was first and what
// they chose, or why nobody is asked any more, where the two were.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button, RowButton } from "@maneman/ui/Button";
import { classes } from "@maneman/ui/classes";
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
import { typeLook } from "@maneman/ui/type";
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

interface LateProps {
  readonly stands: AskStands;
  readonly me: string | null;
}

/** Why it was too late, as the drawer says it. */
export const LateNotice = ({ stands, me }: LateProps) => (
  <div role="status">
    <Notice>{whyLate(stands, me, fullName)}</Notice>
  </div>
);

/** The same for a row, or for the line beneath one. */
export const LateLine = ({ stands, me, className }: LateProps & { readonly className?: string | undefined }) => (
  <InlineMessage tone="error" inline className={className}>
    {whyLate(stands, me, firstName)}
  </InlineMessage>
);

/** Hands the keyboard on once the buttons pressed have gone: to their drawer, or to what opens their row. */
function goOnFromAnswers(): void {
  const row = document.activeElement?.closest("tr, li");
  const inRow = () => [...(row?.querySelectorAll<HTMLElement>("th button, a, button") ?? [])];
  goOnFrom(
    () =>
      document.querySelector<HTMLElement>("dialog[open]") ??
      inRow().find((each) => each.checkVisibility({ visibilityProperty: true })) ??
      document.getElementById("content"),
  );
}

export function AskDecision(props: AskStepProps) {
  const { task, subject, me, asked, onDecided, inDrawer = false, onRefused } = props;
  const [busy, once] = useOneAtATime();
  const [refused, setOwnRefused] = useState<string | null>(null);
  const setRefused = onRefused ?? setOwnRefused;
  const isLate = asked.stands !== null;
  if (asked.stands !== null && inDrawer) return <LateNotice stands={asked.stands} me={me} />;
  if (asked.stands !== null && onRefused === undefined)
    return (
      <span className={shared.asked}>
        <LateLine stands={asked.stands} me={me} className={shared.askedWords} />
      </span>
    );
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
      <div className={typeLook("body", shared.cardActions)}>
        <Button icon={ACTION_ICONS.circleCheck} variant="primary" size="small" disabled={busy} onClick={decide("call")}>
          {copy.call}
        </Button>
        <Button
          icon={ACTION_ICONS.circleX}
          variant="secondary"
          size="small"
          disabled={busy}
          onClick={decide("dont_call")}
        >
          {copy.dontCall}
        </Button>
        {why}
      </div>
    );
  // Too late, with the reason beneath the row: the buttons leave their room empty, so nothing in the row moves. Keyed, so
  // the one pressed is gone from the page and the keyboard goes on.
  return (
    <span key={String(isLate)} className={classes(shared.asked, isLate && shared.askedGone)}>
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
      {why}
    </span>
  );
}
