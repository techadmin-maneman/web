// A call's drawer: what it says in English and Hindi and what it finds out, changed where they read, and at its foot
// approved in both at once (docs/decisions/0441-calls-in-the-flows.md), as a message's is (./MessageDrawer.tsx).

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import form from "@maneman/ui/forms.module.css";
import { errorText } from "@maneman/web-kit/refusal";
import type { FlowStep } from "@rules/policy/flows.ts";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { callSaid } from "../content/call-said.ts";
import { drawers } from "../content/flow-drawers.ts";
import { said as copy } from "../content/said.ts";
import { Approval } from "./Approval.tsx";
import { CallFinds, LateRow, TriesRow } from "./CallFinds.tsx";
import { pastOf, shownOf, wordsFrom, type CallStanding, type CallWords } from "./call-said.ts";
import { saysLate, saysType } from "./finds.ts";
import type { FlowPage } from "./flow-view.ts";
import { giveBack, SaidFoot } from "./SaidFoot.tsx";
import { SaidHistory } from "./SaidHistory.tsx";
import { CallRows } from "./SaidRows.tsx";
import { ApprovedRow, SaidTop, Spoken } from "./SaidTop.tsx";
import type { Language, StepSaid, Version } from "./said.ts";
import { TestCall } from "./TestCall.tsx";
import { Told } from "./Told.tsx";
import { TypedIn, useTypedIn, useUnsaved } from "./Unsaved.tsx";
import { useCallWords } from "./useCallWords.ts";
import styles from "./said.module.css";

type Call = Extract<FlowStep, { kind: "call" }>;
type Words = ReturnType<typeof useCallWords>;

const LINES = { look: "heard", details: [] } as const;
const findsLines = ({ asks }: CallWords): string =>
  asks.length === 0 ? callSaid.finds.nothing : asks.map((ask) => `${ask.name}: ${saysType(ask)}`).join("\n");
const triesLine = ({ tries, hours_apart: apart }: CallWords): string => callSaid.tries.value(tries, apart);

/** What it finds out, how late it may go and how often it is tried, each over what stands now, where the new words change it. */
function SharedChanges({ call, isNamed }: { call: CallStanding; isNamed: boolean }) {
  const { going, new: next } = call;
  if (next === null) return null;
  // One level down where the step's own name heads them.
  const Heading = isNamed ? "h4" : "h3";
  const parts = [
    { title: callSaid.finds.title, lines: findsLines },
    { title: callSaid.late.label, lines: ({ longest }: CallWords) => saysLate(longest) },
    { title: callSaid.tries.label, lines: triesLine },
  ];
  return parts.map(({ title, lines }) => {
    const [now, before] = [lines(next.words), going === null ? null : lines(going.words)];
    if (now === before) return null;
    return (
      <section key={title} className={form.group}>
        <Heading className={form.ruleTitle}>{title}</Heading>
        <div className={styles.version}>
          {before !== null && <span className={styles.tag}>{copy.versions.new}</span>}
          <Spoken said={LINES} text={now} language="en" />
        </div>
        {before !== null && (
          <div className={styles.version}>
            <span className={styles.tag}>{copy.versions.now}</span>
            <Spoken said={LINES} text={before} language="en" old />
          </div>
        )}
      </section>
    );
  });
}

/** The call's words as every step's are drawn (./said.ts). */
export function saidOf(call: CallStanding, keep: Words["keep"]): StepSaid {
  return {
    ...shownOf(call),
    noHindi: drawers.noHindiCall,
    keep:
      keep === null
        ? null
        : async (language, text) => {
            const script = wordsFrom(call)?.script ?? { en: "", hi: "" };
            const answer = await keep({ script: { ...script, [language]: text } });
            return answer.ok ? null : errorText(callSaid.errors, answer);
          },
    shared: (isNamed) => <SharedChanges call={call} isNamed={isNamed} />,
  };
}

function Approved({ call }: { call: CallStanding }) {
  const approved = (call.new ?? call.going)?.approved ?? null;
  // Words that came with the flow were approved by nobody here.
  return call.new === null && approved === null ? null : <ApprovedRow approved={approved} />;
}

interface BodyProps {
  readonly page: FlowPage;
  readonly step: Call;
  /** Null where they could not be read: the flow's own copy of the step is shown, and nothing changes there. */
  readonly call: CallStanding | null;
  readonly words: Words;
}

/** What the words of one version find out, and the step's other rows. */
function Beneath(props: BodyProps & { readonly shown: CallWords | Call; readonly keep: Words["keep"] }) {
  const { page, step, call, shown, keep } = props;
  return (
    <>
      {call !== null && (
        <CallFinds asks={shown.asks} used={call.used_asks} keep={keep === null ? null : (asks) => keep({ asks })} />
      )}
      <CallRows
        page={page}
        step={step}
        late={<LateRow longest={shown.longest} keep={keep} />}
        tries={<TriesRow step={shown} keep={keep} />}
        stands={call !== null && <Approved call={call} />}
      />
    </>
  );
}

/** The words, what they find out, the step's other rows and the words before, in the language and version chosen. */
function CallBody({ page, step, call, words }: BodyProps) {
  const [language, setLanguage] = useState<Language>("en");
  const [version, setVersion] = useState<Version>("new");
  const [typedIn, tell] = useTypedIn();
  const { goBack } = words;
  const [going, next] = [call?.going ?? null, call?.new ?? null];
  // Those heard now are changed only where there are no new ones, which the first change begins.
  const isOld = next !== null && going !== null && version === "now";
  const rest = { page, step, call, words };
  return (
    <>
      {call !== null && <SaidTop said={saidOf(call, words.keep)} onLanguage={setLanguage} onVersion={setVersion} />}
      {isOld && <Beneath key="old" {...rest} shown={going.words} keep={null} />}
      <TypedIn value={tell}>
        {/* With something typed in them they stay as they are, out of sight, while the old ones are read. */}
        {(!isOld || typedIn.size > 0) && (
          <div hidden={isOld}>
            <Beneath {...rest} shown={(next ?? going)?.words ?? step} keep={call === null ? null : words.keep} />
          </div>
        )}
      </TypedIn>
      {call !== null && (
        <SaidHistory
          past={pastOf(call, language)}
          language={language}
          asks={callSaid.back(call.standing !== null)}
          busy={words.busy}
          onBack={goBack === null ? null : () => void goBack(call)}
        />
      )}
    </>
  );
}

/** The approval of this call's new words, in its drawer's place. */
function ApproveOne(props: {
  readonly id: string;
  readonly name: string;
  readonly call: CallStanding;
  readonly words: Words;
  readonly approve: NonNullable<Words["approve"]>;
  readonly approver: RefObject<HTMLButtonElement | null>;
}) {
  const { id, name, call, words, approve, approver } = props;
  return (
    <Approval
      name={name}
      steps={[{ id, name, said: saidOf(call, null) }]}
      moved={words.moved}
      busy={words.busy}
      refusal={words.refusal}
      onApprove={() => void approve(call)}
      onClose={() => {
        words.openApproval(false);
        giveBack(approver);
      }}
    />
  );
}

interface Props {
  readonly page: FlowPage;
  readonly step: Call;
  readonly title: string;
  /** What the flow says of the step, over its words. */
  readonly above: ReactNode;
  /** Takes the step out of the flow; undefined where it may not be. */
  readonly remove: ReactNode;
}

export function CallDrawer({ page, step, title, above, remove }: Props) {
  const at = { id: page.flow.id, step: step.id };
  const words = useCallWords(at.id, at.step, page.reread);
  const { loaded, call, approve, late } = words;
  const [isTesting, setTesting] = useState(false);
  const approver = useRef<HTMLButtonElement>(null);
  const tester = useRef<HTMLButtonElement>(null);
  const { leave, within, question } = useUnsaved();
  const endTest = () => {
    setTesting(false);
    giveBack(tester);
  };
  if (call !== null && approve !== null && words.isApproving) {
    return <ApproveOne id={step.id} name={title} call={call} words={words} approve={approve} approver={approver} />;
  }
  if (call !== null && isTesting) {
    return (
      <TestCall
        at={at}
        name={title}
        call={call}
        onMoved={async () => {
          await words.testMoved();
          endTest();
        }}
        onClose={endTest}
      />
    );
  }
  const discard =
    call === null || words.discard === null
      ? null
      : { body: callSaid.discard.body, onYes: () => void words.discard?.(call) };
  const hasFoot =
    words.mayTest || approve !== null || discard !== null || remove !== undefined || words.refusal !== null;
  const foot = (
    <SaidFoot
      words={words}
      discard={discard}
      remove={remove}
      approver={approver}
      tester={tester}
      onApprove={() => {
        leave(() => {
          words.openApproval(true);
        });
      }}
      onTest={() => {
        leave(() => {
          words.startTest();
          setTesting(true);
        });
      }}
    />
  );
  return (
    <FormDrawer
      title={title}
      sub={page.flow.name}
      foot={loaded.state === "loading" || !hasFoot ? undefined : foot}
      onClose={() => {
        leave(() => {
          page.choose(null);
        });
      }}
    >
      {above}
      {call?.calls_on === false && (
        <div className={styles.note}>
          <Notice tone="warning">{callSaid.off}</Notice>
        </div>
      )}
      {late !== null && <Told tone="warning" words={late} />}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={words.retry} requestId={loaded.requestId} />}
      {within(loaded.state !== "loading" && <CallBody page={page} step={step} call={call} words={words} />)}
      {question}
    </FormDrawer>
  );
}
