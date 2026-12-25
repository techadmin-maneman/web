// A call's drawer: its kind (./CallKind.tsx) and what it says in English and Hindi, changed where they read, and at its
// foot approved in both at once (docs/decisions/0441-calls-in-the-flows.md), as a message's is (./MessageDrawer.tsx).

import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Notice } from "@maneman/ui/Notice";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { typeLook } from "@maneman/ui/type";
import form from "@maneman/ui/forms.module.css";
import { errorText } from "@maneman/web-kit/refusal";
import type { FlowStep } from "@rules/policy/flows.ts";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { callSaid } from "../content/call-said.ts";
import { drawers } from "../content/flow-drawers.ts";
import { said as copy } from "../content/said.ts";
import { Approval } from "./Approval.tsx";
import { kindNotes, newAnswers } from "./call-kind.ts";
import { CallKindRow, FindsOut, KindsWay, ToldRow } from "./CallKind.tsx";
import { pastOf, shownOf, wordsFrom, type CallStanding, type CallWords } from "./call-said.ts";
import { LateRow, TriesRow } from "./CallTimes.tsx";
import { kindsNamed, sharedBy, type NamedKinds } from "./finds.ts";
import type { FlowPage } from "./flow-view.ts";
import { giveBack, SaidFoot } from "./SaidFoot.tsx";
import { SaidHistory } from "./SaidHistory.tsx";
import { CallRows } from "./SaidRows.tsx";
import { ApprovedRow, SaidTop, Spoken } from "./SaidTop.tsx";
import type { Language, StepSaid, Version } from "./said.ts";
import { TestCall } from "./TestCall.tsx";
import { Told } from "../lib/Told.tsx";
import { TypedIn, useTypedIn, useUnsaved } from "../lib/Unsaved.tsx";
import { useCallWords } from "./useCallWords.ts";
import styles from "./said.module.css";

type Call = Extract<FlowStep, { kind: "call" }>;
type Words = ReturnType<typeof useCallWords>;

const LINES = { look: "heard", details: [] } as const;

/** What both languages share, each over what stands now, where the new words change it. */
function SharedChanges({ call, kinds, isNamed }: { call: CallStanding; kinds: NamedKinds; isNamed: boolean }) {
  const { going, new: next } = call;
  if (next === null) return null;
  // One level down where the step's own name heads them.
  const Heading = isNamed ? "h4" : "h3";
  return sharedBy(kinds).map(({ title, lines }) => {
    const [now, before] = [lines(next.words).join("\n"), going === null ? null : lines(going.words).join("\n")];
    if (now === before) return null;
    return (
      <section key={title} className={form.group}>
        <Heading className={typeLook("card", form.ruleTitle)}>{title}</Heading>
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
export function saidOf(
  call: CallStanding,
  { kinds, keep }: { readonly kinds: NamedKinds; readonly keep: Words["keep"] },
): StepSaid {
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
    shared: (isNamed) => <SharedChanges call={call} kinds={kinds} isNamed={isNamed} />,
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

interface VersionProps extends BodyProps {
  /** The words of the version shown. */
  readonly shown: CallWords | Call;
  readonly keep: Words["keep"];
}

/** What the words of one version find out, and the step's other rows. */
function Beneath({ page, step, call, shown, keep }: VersionProps) {
  const { call_kinds: kinds } = page.flow;
  const { call_kind: kind } = shown;
  return (
    <>
      <FindsOut asks={shown.asks} added={newAnswers(page.flow, step.id, kind)} />
      <CallRows
        page={page}
        step={step}
        told={<ToldRow kinds={kinds} kind={kind} />}
        late={<LateRow longest={shown.longest} keep={keep} />}
        tries={<TriesRow step={shown} keep={keep} />}
        stands={call !== null && <Approved call={call} />}
      />
    </>
  );
}

/** What is said over the call's kind, and the kind: as the version chosen has it. */
function KindTop({ page, step, call, shown, keep, hidden = false }: VersionProps & { readonly hidden?: boolean }) {
  const { flow } = page;
  const about = { id: step.id, call_kind: shown.call_kind, longest: shown.longest };
  return (
    <>
      {/* One that comes with a kind just saved is read out. */}
      <div className={styles.live} role="status">
        {kindNotes(flow, about, { call, mayChange: keep !== null }).map(({ tone, words, leads }) => (
          <div key={words} className={styles.note} hidden={hidden}>
            <Notice tone={tone}>
              {words} {leads === true && <KindsWay />}
            </Notice>
          </div>
        ))}
      </div>
      <CallKindRow kinds={flow.call_kinds} kind={shown.call_kind} keep={keep} hidden={hidden} />
    </>
  );
}

/** The kind, the words, what they find out, the step's other rows and the words before, in the language and version chosen. */
function CallBody({ page, step, call, words }: BodyProps) {
  const [language, setLanguage] = useState<Language>("en");
  const [version, setVersion] = useState<Version>("new");
  const [typedIn, tell] = useTypedIn();
  const { goBack } = words;
  const [going, next] = [call?.going ?? null, call?.new ?? null];
  // Those heard now are changed only where there are no new ones, which the first change begins.
  const isOld = next !== null && going !== null && version === "now";
  const kinds = kindsNamed(page.flow);
  const rest = { page, step, words };
  const old = { ...rest, call: call && { ...call, new: null }, shown: going?.words ?? step, keep: null };
  const now = { ...rest, call, shown: (next ?? going)?.words ?? step, keep: call === null ? null : words.keep };
  return (
    <>
      {isOld && <KindTop {...old} />}
      <TypedIn value={tell}>{(!isOld || typedIn.size > 0) && <KindTop {...now} hidden={isOld} />}</TypedIn>
      {call !== null && (
        <SaidTop said={saidOf(call, { kinds, keep: words.keep })} onLanguage={setLanguage} onVersion={setVersion} />
      )}
      {isOld && <Beneath key="old" {...old} />}
      <TypedIn value={tell}>
        {/* With something typed in them they stay as they are, out of sight, while the old ones are read. */}
        {(!isOld || typedIn.size > 0) && (
          <div hidden={isOld}>
            <Beneath {...now} />
          </div>
        )}
      </TypedIn>
      {call !== null && (
        <SaidHistory
          past={pastOf(call, language, kinds)}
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
  readonly kinds: NamedKinds;
  readonly words: Words;
  readonly approve: NonNullable<Words["approve"]>;
  readonly approver: RefObject<HTMLButtonElement | null>;
}) {
  const { id, name, call, kinds, words, approve, approver } = props;
  return (
    <Approval
      name={name}
      steps={[{ id, name, said: saidOf(call, { kinds, keep: null }) }]}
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

/** What the foot asks before the new words go; null where there are none to let go. */
function discardOf({ discard }: Words, call: CallStanding | null) {
  if (call === null || discard === null) return null;
  const body = call.leaves === "waiting" ? callSaid.discard.bodyWaiting : callSaid.discard.body;
  return { body, onYes: () => void discard(call) };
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
  const { leave, close, within, question } = useUnsaved(() => {
    page.choose(null);
  });
  const endTest = () => {
    setTesting(false);
    giveBack(tester);
  };
  if (call !== null && approve !== null && words.isApproving) {
    const asked = { id: step.id, name: title, call, kinds: kindsNamed(page.flow) };
    return <ApproveOne {...asked} words={words} approve={approve} approver={approver} />;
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
  const discard = discardOf(words, call);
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
      onClose={close}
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
