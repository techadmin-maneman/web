// What Growth decide a call by, in its task's drawer (./TaskDetail.tsx): whose number it is and how it reached us, then
// what the call would say to them; the two answers (./AskDecision.tsx) are at its foot.

import { VERBS } from "@maneman/brand/action-icons";
import { classes } from "@maneman/ui/classes";
import { NoValue } from "@maneman/ui/NoValue";
import { ReadLines } from "@maneman/ui/RecordRows";
import { Segmented } from "@maneman/ui/Segmented";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useLoad } from "@maneman/ui/useLoad";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { apiNow } from "@maneman/web-kit/clock";
import { indiaDate, todayInIndia } from "@maneman/web-kit/dates";
import { plainDay } from "@maneman/web-kit/plain-date";
import { channelNamed } from "@rules/policy/channels.ts";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { Task } from "../api.ts";
import { callAsks as copy } from "../content/call-asks.ts";
import { said } from "../content/said.ts";
import { timeline } from "../content/timeline.ts";
import { stageNamed } from "../content/try-ons.ts";
import { OpsLink } from "../frame/Shell.tsx";
import { useMayCall } from "../lib/access.ts";
import { useInSight } from "../lib/in-sight.ts";
import { phoneWords } from "../lib/phone.ts";
import { flowPath, mayFollow } from "../route.ts";
import { answerAsk, LateNotice } from "./AskDecision.tsx";
import { useMayDecide, type AskStands, type AskStepProps } from "./AskStep.tsx";
import { TaskBar } from "./TaskBar.tsx";
import { tasksApi, type CallAsk } from "./tasks-api.ts";
import shared from "./tasks.module.css";

type Facts = Extract<Task["facts"], { group: "call_this_number" }>;
interface Fact {
  readonly term: string;
  readonly details: ReactNode;
}

const orNone = (words: string | null) => words ?? <NoValue />;

/** "Today, 9:35 am, on the booking form". */
function leftWords(left: NonNullable<CallAsk["left"]>): string {
  const day = indiaDate(left.at);
  return copy.left(day === todayInIndia(apiNow()) ? timeline.days.today : plainDay(day), left.at, left.source);
}

function factsOf(ask: CallAsk): Fact[] {
  const place = [ask.pincode, ask.city].filter((part) => part !== null).join(", ");
  const from = [channelNamed(ask.channel), ask.campaign].filter((part) => part !== null).join(", ");
  return [
    { term: copy.rows.number, details: copy.notProved(phoneWords(ask.mobile)) },
    { term: copy.rows.from, details: from },
    { term: copy.rows.left, details: orNone(ask.left === null ? null : leftWords(ask.left)) },
    { term: copy.rows.pincode, details: orNone(place === "" ? null : place) },
    { term: copy.rows.hairLoss, details: orNone(stageNamed(ask.loss_extent)) },
  ];
}

/** The step the call is, and the way to it for one who may open flows. */
function FlowLink({ flow, flow_name: name, step, nth }: Facts) {
  const mayCall = useMayCall();
  const words = timeline.call.step(name, nth);
  const to = `${flowPath(flow)}#${step}`;
  return mayFollow(mayCall, to) ? <OpsLink to={to}>{words}</OpsLink> : words;
}

/** The script as they would hear it, in each language it is written in; nothing for one not written. */
function Says({ says }: Pick<CallAsk, "says">) {
  const written = (["en", "hi"] as const).flatMap((each) => {
    const words = says[each];
    return words === null ? [] : [{ each, words }];
  });
  const [language, setLanguage] = useState<"en" | "hi">("en");
  const shown = written.find(({ each }) => each === language) ?? written[0];
  if (shown === undefined) return null;
  return (
    <section className={classes(form.group, shared.says)}>
      <h3 className={typeLook("card", form.ruleTitle)}>{copy.says}</h3>
      {written.length > 1 && (
        <Segmented
          label={said.language}
          options={written.map(({ each }) => [each, said.languages[each]] as const)}
          value={shown.each}
          onChange={setLanguage}
        />
      )}
      <div lang={shown.each}>
        <ReadLines>{shown.words}</ReadLines>
      </div>
    </section>
  );
}

const AskWaits = () => (
  <>
    <PanelLoading />
    <TaskBar />
  </>
);

const LET_GO: AskStands = { outcome: "let_go", decided_by: null };

interface Props extends Omit<AskStepProps, "lateBeneath"> {
  readonly facts: Facts;
  /** The facts any task has, with these between its client and whose it is. */
  readonly draw: (between: readonly Fact[]) => ReactNode;
}

/** The two answers in the drawer's bar, or why neither is left. */
function Answers(step: AskStepProps) {
  const mayDecide = useMayDecide(step.task);
  const { stands } = step.asked;
  // The buttons pressed are at the drawer's foot, and what came of them is said among its facts.
  const [opened] = useState(stands);
  const line = useInSight(stands === opened ? null : stands);
  if (stands !== null) return <LateNotice stands={stands} me={step.me} line={line} />;
  if (!mayDecide) return <TaskBar />;
  return (
    <TaskBar
      no={{ id: "dont_call", label: copy.dontCall, icon: VERBS.decline, work: answerAsk(step, "dont_call") }}
      acts={[{ id: "call", label: copy.call, icon: VERBS.approve, work: answerAsk(step, "call") }]}
    />
  );
}

export function AskDetail({ facts, draw, ...step }: Props) {
  const { task, me } = step;
  const { stands, onStands } = step.asked;
  const [loaded, retry] = useLoad(useCallback(() => tasksApi.callAsk(task.id), [task.id]));
  // Since the list was read their number has gone, or the ask was over long enough to be told of no more: nothing is
  // left to do with the task, here or on its row.
  const isLetGo = loaded.state === "failed" && loaded.notFound && stands === null;
  useEffect(() => {
    if (isLetGo) onStands(LET_GO);
  }, [isLetGo, onStands]);
  const flow = { term: copy.rows.flow, details: <FlowLink {...facts} /> };
  if (loaded.state === "loading") return <AskWaits />;
  if (loaded.state === "failed" && !loaded.notFound)
    return (
      <>
        <PanelFailed onRetry={retry} requestId={loaded.requestId} />
        <TaskBar />
      </>
    );
  if (loaded.state === "failed")
    return (
      <>
        {draw([flow])}
        <LateNotice stands={stands ?? LET_GO} me={me} />
      </>
    );
  return (
    <>
      {draw([...factsOf(loaded.value), flow])}
      <Answers {...step} />
      <Says says={loaded.value.says} />
    </>
  );
}
