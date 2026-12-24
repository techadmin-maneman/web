// A message's drawer: its words in English and Hindi, changed where they read, and at its foot approved in both at once,
// or discarded (docs/decisions/0442-new-wording-goes-to-whatsapp.md); at its end the words it has had. Its other rows are the flow's (./SaidRows.tsx).

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Badge } from "@maneman/ui/Badge";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { EditableRow } from "@maneman/ui/EditableRow";
import { TextInput } from "@maneman/ui/Field";
import { FormDrawer } from "@maneman/ui/FormDrawer";
import { Icon } from "@maneman/ui/Icon";
import { InlineMessage } from "@maneman/ui/InlineMessage";
import { Notice } from "@maneman/ui/Notice";
import { ReadRow } from "@maneman/ui/RecordRows";
import { PanelFailed, PanelLoading } from "@maneman/ui/States";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { EDITING } from "../content/common.ts";
import { drawers } from "../content/flow-drawers.ts";
import { said as copy } from "../content/said.ts";
import { Approval } from "./Approval.tsx";
import type { Flow, FlowPage } from "./flow-view.ts";
import { backAsks, pastOf, shownOf, standsIn, standsOf, wordsFrom, type MessageWords } from "./message-said.ts";
import { SaidHistory } from "./SaidHistory.tsx";
import { ApprovedRow, SaidTop } from "./SaidTop.tsx";
import { LANGUAGES, type Language, type StepSaid } from "./said.ts";
import { TestMessage } from "./TestMessage.tsx";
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
    const key = `${language} ${String(mayChange)} ${String(at)}`;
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
          <TextInput
            {...control}
            lang={language}
            maxLength={longest}
            value={typed}
            onChange={(event) => {
              type(event.target.value);
            }}
          />
        )}
      </EditableRow>
    );
  });
}

/** The message's words as every step's are drawn (./said.ts). */
export function saidOf(message: MessageWords, keep: Words["keep"]): StepSaid {
  const labelsIn = (language: Language) => wordsFrom(message, language).buttons.map(({ label }) => label);
  return {
    ...shownOf(message),
    ...standsOf(message),
    noHindi: drawers.noHindi,
    keep: keep === null ? null : (language, text) => keep(language, text, labelsIn(language)),
    rows: (language, version, mayChange) => (
      <ButtonRows
        buttons={(version === "now" ? message.going[language] : wordsFrom(message, language))?.buttons ?? []}
        language={language}
        longest={message.longest.label}
        mayChange={mayChange}
        keep={async (labels) => (await keep?.(language, wordsFrom(message, language).text, labels)) ?? null}
      />
    ),
  };
}

/** Where each language stands with WhatsApp, and who approved both. */
function StandingRows({ message, passed }: { message: MessageWords; passed: Said }) {
  const isPassed = { en: passed.approved, hi: passed.hi_approved };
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

/** The new words discarded in both languages, asked once. */
function Discard({ words, message }: { words: Words; message: MessageWords }) {
  const [isAsked, setAsked] = useState(false);
  const { busy, discard } = words;
  if (discard === null) return null;
  return (
    <>
      <Button
        variant="outline"
        size="small"
        icon={ACTION_ICONS.undo2}
        busy={busy}
        onClick={() => {
          setAsked(true);
        }}
      >
        {copy.discard.button}
      </Button>
      {isAsked && (
        <ConfirmSheet
          title={copy.discard.asks}
          body={message.standing === "with_whatsapp" ? copy.discard.bodyWith : copy.discard.body}
          yes={copy.discard.button}
          no={copy.discard.keep}
          onYes={() => {
            setAsked(false);
            void discard(message);
          }}
          onNo={() => {
            setAsked(false);
          }}
        />
      )}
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

/** What came of a discard or a going back that was too late. */
function Late({ words }: { words: string }) {
  return (
    <div className={styles.note}>
      <Notice tone="warning">
        <span role="alert">{words}</span>
      </Notice>
    </div>
  );
}

/** The keyboard back on what opened a drawer in this one's place, once this one is drawn again, at its top. */
function giveBack(opener: RefObject<HTMLButtonElement | null>): void {
  requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
}

/** What may be done with the words, and what came of the last of it. */
function Foot(props: {
  readonly words: Words;
  /** Who the last test went to; null where none has. */
  readonly sentTo: string | null;
  readonly remove: ReactNode;
  readonly onTest: () => void;
  readonly approver: RefObject<HTMLButtonElement | null>;
  readonly tester: RefObject<HTMLButtonElement | null>;
}) {
  const { words, sentTo, remove, onTest, approver, tester } = props;
  const { words: message, approve, refusal } = words;
  return (
    <>
      {approve !== null && (
        <Button
          ref={approver}
          variant="primary"
          size="small"
          disabled={words.busy}
          onClick={() => {
            words.openApproval(true);
          }}
        >
          {copy.approve.title}
        </Button>
      )}
      {words.mayTest && (
        <Button
          ref={tester}
          variant="outline"
          size="small"
          icon={ACTION_ICONS.send}
          disabled={words.busy}
          onClick={() => {
            onTest();
          }}
        >
          {copy.test.title}
        </Button>
      )}
      {message !== null && <Discard words={words} message={message} />}
      {remove}
      {sentTo !== null && (
        <InlineMessage tone="saved" inline>
          {copy.test.sent(sentTo)}
        </InlineMessage>
      )}
      {refusal !== null && <InlineMessage tone="error">{refusal}</InlineMessage>}
    </>
  );
}

interface Props {
  readonly page: FlowPage;
  readonly said: Said;
  readonly title: string;
  /** What the flow says of the step, over its words. */
  readonly above: ReactNode;
  /** The step's other rows, around where its words stand with WhatsApp. */
  readonly rows: (stands: ReactNode) => ReactNode;
  /** Takes the step out of the flow; undefined where it may not be. */
  readonly remove: ReactNode;
}

export function MessageDrawer({ page, said, title, above, rows, remove }: Props) {
  const words = useMessageWords(said.template, page.reread);
  const { loaded, words: message, approve, late, refusal } = words;
  const [chosen, setChosen] = useState<Language | null>(null);
  const [isTesting, setTesting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const approver = useRef<HTMLButtonElement>(null);
  const tester = useRef<HTMLButtonElement>(null);
  if (message !== null && approve !== null && words.isApproving) {
    return (
      <Approval
        name={title}
        steps={[{ id: said.template, name: title, said: saidOf(message, null) }]}
        moved={words.moved}
        busy={words.busy}
        refusal={refusal}
        onApprove={() => void approve(message)}
        onClose={() => {
          words.openApproval(false);
          giveBack(approver);
        }}
      />
    );
  }
  if (message !== null && words.mayTest && isTesting) {
    return (
      <TestMessage
        name={title}
        message={message}
        onSent={(who) => {
          setSentTo(who);
          setTesting(false);
          giveBack(tester);
        }}
        onClose={() => {
          setTesting(false);
          giveBack(tester);
        }}
      />
    );
  }
  const foot = (
    <Foot
      words={words}
      sentTo={sentTo}
      remove={remove}
      approver={approver}
      tester={tester}
      onTest={() => {
        setSentTo(null);
        setTesting(true);
      }}
    />
  );
  const hasFoot =
    words.mayTest || approve !== null || words.discard !== null || remove !== undefined || refusal !== null;
  return (
    <FormDrawer
      title={title}
      sub={page.flow.name}
      foot={loaded.state === "loading" || !hasFoot ? undefined : foot}
      onClose={() => {
        page.choose(null);
      }}
    >
      {above}
      {late !== null && <Late words={late} />}
      {loaded.state === "loading" && <PanelLoading />}
      {loaded.state === "failed" && <PanelFailed onRetry={words.retry} requestId={loaded.requestId} />}
      {message !== null && <SaidTop said={saidOf(message, words.keep)} onLanguage={setChosen} />}
      {loaded.state !== "loading" && rows(message && <StandingRows message={message} passed={said} />)}
      {message !== null && <History words={words} message={message} chosen={chosen} />}
    </FormDrawer>
  );
}
