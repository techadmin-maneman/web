// A message's drawer: its words in English and Hindi, changed where they read, and at its foot approved in both at once,
// or discarded (docs/decisions/0442-new-wording-goes-to-whatsapp.md); at its end the words it has had. Its other rows are the flow's (./SaidRows.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { EditableRow } from "@maneman/ui/EditableRow";
import { TextInput, type FieldControl } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Icon } from "@maneman/ui/Icon";
import { Notice } from "@maneman/ui/Notice";
import { ReadRow } from "@maneman/ui/RecordRows";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { isOwnMessage } from "@rules/policy/own-messages.ts";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { EDITING } from "../content/common.ts";
import { drawers } from "../content/flow-drawers.ts";
import { said as copy } from "../content/said.ts";
import { Approval } from "./Approval.tsx";
import type { Flow, FlowPage } from "./flow-view.ts";
import { KindRow } from "./KindRow.tsx";
import { backAsks, pastOf, shownOf, standsIn, standsOf, wordsFrom, type MessageWords } from "./message-said.ts";
import { giveBack, SaidFoot } from "./SaidFoot.tsx";
import { SaidHistory } from "./SaidHistory.tsx";
import { ApprovedRow, SaidTop } from "./SaidTop.tsx";
import { LANGUAGES, type Language, type StepSaid, type Version, type Which } from "./said.ts";
import { TestMessage } from "./TestMessage.tsx";
import { Told } from "../lib/Told.tsx";
import { useTyped, useUnsaved } from "../lib/Unsaved.tsx";
import { useMessageWords } from "./useMessageWords.ts";
import styles from "./said.module.css";

type Said = Flow["messages"][number];
type Words = ReturnType<typeof useMessageWords>;
type ButtonWords = NonNullable<MessageWords["going"]["en"]>["buttons"][number];

/** A button whose label may not change: the one that stops messages says why. */
function KeptButton({ button, language, mayChange }: { button: ButtonWords; language: Language; mayChange: boolean }) {
  const isStop = button.kind === "stop";
  return (
    <ReadRow
      label={isStop ? drawers.stopButton : drawers.button}
      value={
        <span className={styles.withLock}>
          <span lang={language}>{button.label}</span>
          {isStop && mayChange && (
            <span className={styles.lock} role="img" aria-label={copy.stopKept} title={copy.stopKept}>
              <Icon d={ACTION_ICONS.lock} size="xs" />
            </span>
          )}
        </span>
      }
    />
  );
}

function LabelBox(props: {
  readonly control: FieldControl;
  readonly language: Language;
  readonly longest: number;
  readonly typed: string;
  readonly type: (typed: string) => void;
}) {
  const { control, language, longest, typed, type } = props;
  useTyped(language, typed, control.id);
  return (
    <TextInput
      {...control}
      lang={language}
      maxLength={longest}
      value={typed}
      onChange={(event) => {
        type(event.target.value);
      }}
    />
  );
}

/** What each of a message's buttons says, the row of each that may change with a box of its own. */
function ButtonRows(props: {
  readonly buttons: readonly ButtonWords[];
  readonly language: Language;
  readonly longest: number;
  readonly mayChange: boolean;
  readonly keep: (labels: readonly string[]) => Promise<string | null>;
}) {
  const { buttons, language, longest, mayChange, keep } = props;
  const labels = buttons.map(({ label }) => label);
  return buttons.map((button, at) => {
    const key = `${language} ${String(at)}`;
    if (button.locked) return <KeptButton key={key} button={button} language={language} mayChange={mayChange} />;
    return (
      <EditableRow<string>
        key={key}
        label={drawers.button}
        words={EDITING}
        mayChange={mayChange}
        value={<span lang={language}>{button.label}</span>}
        start={() => button.label}
        save={(typed) => keep(labels.with(at, typed.trim()))}
      >
        {(control, typed, type) => (
          <LabelBox control={control} language={language} longest={longest} typed={typed} type={type} />
        )}
      </EditableRow>
    );
  });
}

/** Whether a button's label, by its place, is one the new words change, or one they leave. */
const isOf =
  (which: Which, before: readonly ButtonWords[], { buttons: after }: { readonly buttons: readonly ButtonWords[] }) =>
  (_: ButtonWords, at: number): boolean =>
    (before[at]?.label === after[at]?.label) === (which === "same");

/** The message's words as every step's are drawn (./said.ts). */
export function saidOf(message: MessageWords, keep: Words["keep"]): StepSaid {
  const labelsIn = (language: Language) => wordsFrom(message, language).buttons.map(({ label }) => label);
  return {
    ...shownOf(message),
    ...standsOf(message),
    noHindi: drawers.noHindi,
    keep: keep === null ? null : (language, text) => keep(language, text, labelsIn(language)),
    rows: (language, version, mayChange, which) => {
      const before = message.going[language]?.buttons ?? [];
      const buttons = version === "now" ? before : wordsFrom(message, language).buttons;
      const shown = which === undefined ? buttons : buttons.filter(isOf(which, before, wordsFrom(message, language)));
      if (shown.length === 0) return null;
      return (
        <ButtonRows
          buttons={shown}
          language={language}
          longest={message.longest.label}
          mayChange={mayChange}
          keep={async (labels) =>
            keep === null ? copy.errors.not_changeable : keep(language, wordsFrom(message, language).text, labels)
          }
        />
      );
    },
  };
}

/** Whether WhatsApp has passed the words going out, in each language. */
const isPassedIn = ({ approved, hi_approved }: Said) => ({ en: approved, hi: hi_approved });

/** Where each language stands with WhatsApp, and who approved both. */
function StandingRows({ message, passed }: { message: MessageWords; passed: Said }) {
  const isPassed = isPassedIn(passed);
  const approved = message.new === null ? message.going.approved : message.new.approved;
  return (
    <>
      {LANGUAGES.map(([language]) => {
        const [words, tone] = copy.stands[standsIn(message, language, isPassed[language])];
        return (
          <ReadRow key={language} label={drawers.withWhatsApp[language]} value={<Badge tone={tone}>{words}</Badge>} />
        );
      })}
      {/* Words the app came with were approved by nobody here. */}
      {(message.new !== null || approved !== null) && <ApprovedRow approved={approved} />}
    </>
  );
}

/** The words, the step's other rows and the words before, in the language and version chosen. */
function MessageBody(
  props: Pick<Props, "said" | "rows"> & {
    readonly words: Words;
    readonly message: MessageWords;
    readonly within: (boxes: ReactNode) => ReactNode;
    readonly kind: ReactNode;
  },
) {
  const { words, message, said, rows, within, kind } = props;
  const [chosen, setChosen] = useState<Language | null>(null);
  const [version, setVersion] = useState<Version>("new");
  // Beside the words going out now stands who approved those, and where they stand.
  const read = version === "now" ? { ...message, new: null } : message;
  return (
    <>
      {within(<SaidTop said={saidOf(message, words.keep)} onLanguage={setChosen} onVersion={setVersion} />)}
      {rows(<StandingRows message={read} passed={said} />, kind)}
      <History words={words} message={message} chosen={chosen} />
    </>
  );
}

/** The words it has had, in the language shown: the one chosen, or the one its drawer opened on. */
function History(props: { words: Words; message: MessageWords; chosen: Language | null }) {
  const { words, message, chosen } = props;
  const { busy, goBack } = words;
  const language = chosen ?? standsOf(message).opensOn ?? "en";
  return (
    <SaidHistory
      past={pastOf(message, language)}
      language={language}
      asks={backAsks(message)}
      busy={busy}
      onBack={goBack === null ? null : () => void goBack(message)}
    />
  );
}

/** The approval of this message's new words, in its drawer's place. */
function ApproveOne(props: {
  readonly name: string;
  readonly message: MessageWords;
  readonly words: Words;
  readonly approve: NonNullable<Words["approve"]>;
  readonly approver: RefObject<HTMLButtonElement | null>;
}) {
  const { name, message, words, approve, approver } = props;
  return (
    <Approval
      name={name}
      steps={[{ id: message.message, name, said: saidOf(message, null) }]}
      moved={words.moved}
      busy={words.busy}
      refusal={words.refusal}
      onApprove={() => void approve(message)}
      onClose={() => {
        words.openApproval(false);
        giveBack(approver);
      }}
    />
  );
}

/** Whether the foot has anything of the words' own to show. */
const offers = ({ mayTest, approve, discard, refusal }: Words): boolean =>
  mayTest || approve !== null || discard !== null || refusal !== null;

/** What the foot asks before the new words go; null where there are none to let go. */
function discardOf({ discard }: Words, message: MessageWords) {
  if (discard === null) return null;
  const body = message.standing === "with_whatsapp" ? copy.discard.bodyWith : copy.discard.body;
  return { body, onYes: () => void discard(message) };
}

/** The kind of a message ops wrote; the code's own have none to change. */
const kindOf = (said: Said, { editing }: FlowPage, { loaded, readAgain }: Words) =>
  isOwnMessage(said.template) && (
    <KindRow said={said} mayEdit={editing !== null} haveFailed={loaded.state === "failed"} onChanged={readAgain} />
  );

const LockedElsewhere = () => (
  <div className={styles.note}>
    <Notice tone="info">{copy.lockedElsewhere}</Notice>
  </div>
);

interface Props {
  readonly page: FlowPage;
  readonly said: Said;
  readonly title: string;
  /** What the flow says of the step, over its words. */
  readonly above: ReactNode;
  /** Whether this flow locks its words, which `above` then says. */
  readonly isLocked: boolean;
  /** The step's other rows, around where its words stand with WhatsApp and the kind of one ops wrote. */
  readonly rows: (stands: ReactNode, kind: ReactNode) => ReactNode;
  /** Takes the step out of the flow; undefined where it may not be. */
  readonly remove: ReactNode;
}

export function MessageDrawer({ page, said, title, above, isLocked, rows, remove }: Props) {
  const words = useMessageWords(said.template, page);
  const { loaded, words: message, approve, late } = words;
  const [isTesting, setTesting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const approver = useRef<HTMLButtonElement>(null);
  const tester = useRef<HTMLButtonElement>(null);
  const { leave, close, within, question } = useUnsaved(() => {
    page.choose(null);
  });
  const endTest = (who: string | null) => {
    setSentTo(who);
    setTesting(false);
    giveBack(tester);
  };
  if (message !== null && approve !== null && words.isApproving) {
    return <ApproveOne name={title} message={message} words={words} approve={approve} approver={approver} />;
  }
  if (message !== null && words.mayTest && isTesting) {
    return (
      <TestMessage
        name={title}
        message={message}
        passed={LANGUAGES.flatMap(([each]) => (isPassedIn(said)[each] ? [each] : []))}
        onSent={endTest}
        onMoved={async () => {
          await words.testMoved();
          endTest(null);
        }}
        onClose={() => {
          endTest(null);
        }}
      />
    );
  }
  const foot = (
    <SaidFoot
      words={words}
      discard={message === null ? null : discardOf(words, message)}
      sentTo={sentTo}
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
          setSentTo(null);
          setTesting(true);
        });
      }}
    />
  );
  return (
    <FormDrawer
      title={title}
      sub={page.flow.name}
      foot={loaded.state === "loading" || !(offers(words) || remove !== undefined) ? undefined : foot}
      onClose={close}
    >
      {above}
      {message?.locked === true && !isLocked && <LockedElsewhere />}
      {late !== null && <Told tone="warning" words={late} />}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={words.retry} requestId={loaded.requestId} />}
      {loaded.state !== "loading" && message === null && rows(null, kindOf(said, page, words))}
      {message !== null && <MessageBody {...{ words, message, said, rows, within }} kind={kindOf(said, page, words)} />}
      {question}
    </FormDrawer>
  );
}
