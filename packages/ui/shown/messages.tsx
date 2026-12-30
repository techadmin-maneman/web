// The library page's messages and questions (./LibraryPage.tsx).

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { GLYPHS } from "@maneman/brand/icons";
import { useEffect } from "react";
import { Banner } from "../Banner.tsx";
import { Broken } from "../Broken.tsx";
import { Button } from "../Button.tsx";
import { CheckLine, CheckPanel, CheckWarning } from "../CheckPanel.tsx";
import { ConsentLine } from "../ConsentLine.tsx";
import { CopyButton } from "../CopyButton.tsx";
import { DeleteAction } from "../DeleteAction.tsx";
import { EmptyState } from "../EmptyState.tsx";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { ErrorRef } from "../ErrorRef.tsx";
import { InlineMessage } from "../InlineMessage.tsx";
import { MessagePreview } from "../MessagePreview.tsx";
import { Messages } from "../Messages.tsx";
import { Missing } from "../Missing.tsx";
import { Note } from "../Note.tsx";
import { Notice, type NoticeProps } from "../Notice.tsx";
import { Outcome } from "../Outcome.tsx";
import { ProblemCard } from "../ProblemCard.tsx";
import { Refusal, Refused, RefusedPress } from "../Refusal.tsx";
import { Failed, FailedLine, Loading, PanelFailed, PanelLoading, PanelMissing, type LoadingShape } from "../States.tsx";
import { IconActions } from "../icon-actions.ts";
import { oneUndo } from "../one-undo.ts";
import { say, type Saying } from "../say.ts";
import { Toast } from "../Toast.tsx";
import { typeLook } from "../type.ts";
import { UpdateReady } from "../UpdateReady.tsx";
import { VisuallyHidden } from "../VisuallyHidden.tsx";
import { stillToFill } from "./missing.tsx";
import { FRAME } from "./page-words.ts";
import {
  named,
  nothing,
  onCards,
  opening,
  PressedOpen,
  shown,
  taken,
  touched,
  type Ground,
  type Sample,
} from "./sample.tsx";
import { ACTS, LONG_LINE, LONG_NAME, PEOPLE, SAID, STATES } from "./words.ts";

const CARD: readonly Ground[] = ["card"];
/** What a drawer holds. */
const IN_DRAWERS = ["CheckPanel", "CheckLine", "CheckWarning"];
const CARD_AND_INK: readonly Ground[] = ["card", "ink"];

function Breaks(): never {
  throw new Error("The library page’s own, to show what is drawn in a broken part’s place.");
}

const book = (
  <Button variant="secondary" size="small" icon={VERBS.book}>
    {ACTS.book}
  </Button>
);

const remove = <DeleteAction name={PEOPLE.rohan} send={taken} refusal={() => SAID.wrong} onDeleted={nothing} />;

/** The check before a refund, or as a sample changes it. */
const check = (props: Partial<Parameters<typeof CheckPanel>[0]>) => (
  <CheckPanel
    question={SAID.refund}
    lines={SAID.refundLines}
    busy={false}
    onSend={nothing}
    onBack={nothing}
    {...props}
  />
);

const failed = (ground: Ground) => (
  <Failed
    message={SAID.failed}
    retry={ACTS.retry}
    onRetry={nothing}
    button={ground === "ink" ? "onNavy" : "secondary"}
  />
);

const linkNotice = (props: Partial<NoticeProps>) => (
  <Notice tone="bad" title={SAID.linkNotSent} {...props}>
    {SAID.linkRefused}
  </Notice>
);

const ways = {
  main: (
    <Button variant="primary" size="small">
      {ACTS.retry}
    </Button>
  ),
  other: (
    <Button variant="secondary" size="small" words>
      {ACTS.book}
    </Button>
  ),
};

const SHAPES: readonly LoadingShape[] = ["rows", "figures", "text", "box", "line", "card", "page"];
/** As tall as an app's card, a size the site has none of. */
const AS_CARD: ReadonlySet<string> = new Set(["Shape: card", "Shape: page"]);

/** An Undo whose answer never comes, so the message that has one stays as it is pressed. */
const never = () => new Promise<null>(nothing);
const UNDOES = oneUndo((undo) => undo());

/** Says a message as a screen does, and presses its button where the sample is of the button at work. */
function Says({ press = false, ...saying }: Saying & { readonly press?: boolean }) {
  useEffect(() => {
    say(saying);
    if (!press) return undefined;
    // Looked for until it is there: a busy computer may draw the message later than the next moment.
    const looking = setInterval(() => {
      const button = document.querySelector<HTMLElement>("[data-messages] button");
      if (button === null) return;
      clearInterval(looking);
      button.click();
    }, 16);
    return () => {
      clearInterval(looking);
    };
    // Said once, as the sample is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Messages undoes={UNDOES} />;
}

/** A reference copied as it is drawn, by a page that may write to the clipboard or one that may not. */
function Copies({ may }: { readonly may: boolean }) {
  const writeText = () => (may ? Promise.resolve() : Promise.reject(new Error("not allowed")));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  return (
    <PressedOpen>
      <ErrorRef requestId={SAID.requestId} words={SAID.ref} />
    </PressedOpen>
  );
}

/** A write refused, and what its form says of it. */
const REFUSED = { code: "refused" };
const REFUSALS = { refused: SAID.wrong };

export const messages: readonly Sample[] = onCards(IN_DRAWERS, [
  opening("Messages", STATES.rest, "message", () => <Says words={SAID.removed} />),
  opening("Messages", "With Undo", "message-undo", () => <Says words={SAID.removed} undo={never} />),
  opening("Messages", STATES.busy, "message-busy", () => <Says press words={SAID.removed} undo={never} />),
  opening("Messages", STATES.wrong, "message-failed", () => (
    <Says words={SAID.notRemoved} tone="failed" again={nothing} />
  )),
  opening("Messages", STATES.lines, "message-lines", () => <Says words={LONG_LINE} undo={never} />),
  opening("Toast", STATES.rest, "message-toast", () => (
    <>
      <Toast>{SAID.saved}</Toast>
      <Messages />
    </>
  )),
  ...shown("Notice", [
    ["For information", () => <Notice>{SAID.gst}</Notice>],
    ["A warning", () => <Notice tone="warning">{SAID.linkEnds}</Notice>],
    ["Something wrong", () => <Notice tone="bad">{SAID.linkFailed}</Notice>],
    ["With a title", () => linkNotice({})],
    ["With an act", () => linkNotice({ action: { label: ACTS.retry, onPress: nothing } })],
    [STATES.busy, () => linkNotice({ action: { label: ACTS.retry, onPress: nothing, busy: true } })],
    ...named(
      "Opens",
      touched(() => linkNotice({ onOpen: nothing })),
    ),
    [STATES.long, () => <Notice>{LONG_NAME}</Notice>],
  ]),
  ...shown(
    "InlineMessage",
    (
      [
        ["error", SAID.choose],
        ["saved", SAID.saved],
        ["note", SAID.checking],
      ] as const
    ).map(([tone, said]) => [
      `Tone: ${tone}`,
      (ground) => (
        <InlineMessage tone={tone} ground={ground === "ink" ? "ink" : "paper"}>
          {said}
        </InlineMessage>
      ),
    ]),
    CARD_AND_INK,
  ),
  ...shown("Note", [[STATES.rest, () => <Note>{SAID.gst}</Note>]]),
  ...shown("ConsentLine", [
    [
      STATES.rest,
      () => (
        <p className={typeLook("caption")}>
          <ConsentLine line={SAID.linkLine} href="#library" more={SAID.more} />
        </p>
      ),
    ],
    [
      "No words to link",
      () => (
        <p className={typeLook("caption")}>
          <ConsentLine line={{ ...SAID.linkLine, link: null }} href="#library" more={SAID.more} />
        </p>
      ),
    ],
  ]),
  ...shown("Refusal", [
    [STATES.wrong, () => <Refusal said={SAID.wrong} />],
    ["In a line", () => <Refusal inline said={SAID.wrong} />],
    [STATES.lines, () => <Refusal said={LONG_LINE} />],
  ]),
  opening("RefusedPress", STATES.wrong, "refused-press", () => (
    <>
      <RefusedPress row={PEOPLE.rohan} said={SAID.wrong} again={nothing} />
      <Messages />
    </>
  )),
  ...shown("Refused", [[STATES.wrong, () => <Refused failed={REFUSED} errors={REFUSALS} />]]),
  ...shown("Missing", [
    [STATES.wrong, () => <Missing id="library-missing" what={SAID.waits} />],
    [STATES.empty, () => <Missing id="library-not-missing" what={null} />],
  ]),
  ...shown(
    "CopyButton",
    touched(() => <CopyButton text={SAID.requestId} words={SAID.ref} />),
  ),
  ...shown("ErrorRef", [[STATES.rest, () => <ErrorRef requestId={SAID.requestId} words={SAID.ref} />]]),
  opening("ErrorRef", "Copied", "reference-copied", () => <Copies may />),
  opening("ErrorRef", "Not allowed to copy", "reference-whole", () => <Copies may={false} />),
  ...shown("ErrorBoundary", [
    [
      STATES.wrong,
      () => (
        <ErrorBoundary fallback={<Broken title={SAID.stopped} main={ways.main} other={ways.other} />}>
          <Breaks />
        </ErrorBoundary>
      ),
    ],
  ]),
  ...shown("ProblemCard", [
    [STATES.rest, () => <ProblemCard title={FRAME.unsent}>{FRAME.unsentBody}</ProblemCard>],
    ...named(
      "Opens",
      touched(() => (
        <ProblemCard title={FRAME.unsent} onOpen={nothing}>
          {FRAME.unsentBody}
        </ProblemCard>
      )),
    ),
    [
      "In one line",
      () => (
        <ProblemCard runIn title={FRAME.unsent}>
          {FRAME.unsentBody}
        </ProblemCard>
      ),
    ],
  ]),
  opening("CheckPanel", STATES.open, "check", () => check({ warnings: [SAID.refundWarning] })),
  opening("CheckPanel", STATES.busy, "check-busy", () => check({ busy: true })),
  opening("CheckPanel", STATES.off, "check-off", () => check({ ready: false, lines: [SAID.noneToRefund] })),
  ...shown("CheckLine", [[STATES.rest, () => <CheckLine>{SAID.refundLines[0]}</CheckLine>]]),
  ...shown("CheckWarning", [[STATES.rest, () => <CheckWarning>{SAID.refundWarning}</CheckWarning>]]),
  ...shown("DeleteAction", [
    ...touched(() => remove),
    [
      STATES.icon,
      () => (
        <IconActions.Provider value>
          <DeleteAction name={PEOPLE.rohan} send={taken} refusal={() => SAID.wrong} onDeleted={nothing} />
        </IconActions.Provider>
      ),
    ],
    [
      STATES.off,
      () => <DeleteAction disabled name={PEOPLE.rohan} send={taken} refusal={() => SAID.wrong} onDeleted={nothing} />,
    ],
  ]),
  opening("DeleteAction", "Asking", "delete", () => <PressedOpen>{remove}</PressedOpen>),
  ...shown("EmptyState", [
    ["On a page", () => <EmptyState look="page" lines={[SAID.none, SAID.noneDetail]} action={book} />],
    ["On a page, with an icon", () => <EmptyState look="page" icon={ACTION_ICONS.calendar} lines={[SAID.none]} />],
  ]),
  ...shown(
    "EmptyState",
    [
      ["In a panel", () => <EmptyState look="panel" line={SAID.none} />],
      ["All dealt with", () => <EmptyState look="panel" done line={SAID.answered} />],
      [
        "What to do next",
        () => (
          <EmptyState
            look="next"
            icon={ACTION_ICONS.calendar}
            line={SAID.none}
            detail={SAID.noneDetail}
            action={book}
          />
        ),
      ],
      ["One line", () => <EmptyState look="line" line={SAID.none} />],
    ],
    CARD,
  ),
  ...shown(
    "Loading",
    SHAPES.map((shape) => [
      `Shape: ${shape}`,
      (ground) => <Loading label={SAID.loading} shape={shape} ground={ground === "ink" ? "ink" : "paper"} />,
    ]),
    CARD_AND_INK,
  ).map((sample) => ({ ...sample, inApps: AS_CARD.has(sample.state) })),
  ...shown("Failed", [[STATES.wrong, failed]], CARD_AND_INK),
  ...shown("FailedLine", [[STATES.lines, () => <FailedLine message={LONG_LINE}>{book}</FailedLine>]], CARD),
  ...shown(
    "PanelLoading",
    [
      [STATES.busy, () => <PanelLoading />],
      ["People", () => <PanelLoading people count={2} />],
    ],
    CARD,
  ),
  ...shown("Broken", [
    [STATES.wrong, () => <Broken title={SAID.stopped} main={ways.main} other={ways.other} />],
    ["One way on", () => <Broken title={SAID.stopped} main={ways.main} />],
  ]),
  ...shown("Banner", [
    [
      "Tone: navy",
      () => (
        <Banner tone="navy" icon={GLYPHS.cloudOff}>
          {SAID.noSignal}
        </Banner>
      ),
    ],
    [
      "Tone: amber",
      () => (
        <Banner tone="amber" icon={GLYPHS.info}>
          {SAID.linkEnds}
        </Banner>
      ),
    ],
    [
      "Tone: red",
      () => (
        <Banner tone="red" icon={GLYPHS.wrong}>
          {SAID.linkNotSent}
        </Banner>
      ),
    ],
    [
      "With a button",
      () => (
        <Banner
          tone="navy"
          icon={ACTION_ICONS.refreshCw}
          action={
            <Button variant="primary" size="small">
              {SAID.update.action}
            </Button>
          }
        >
          {SAID.update.line}
        </Banner>
      ),
    ],
    [
      "A title and two buttons",
      () => (
        <Banner
          tone="red"
          icon={GLYPHS.wrong}
          title={SAID.linkNotSent}
          action={
            <>
              {ways.other}
              {ways.main}
            </>
          }
        >
          {SAID.linkEnds}
        </Banner>
      ),
    ],
    [
      STATES.lines,
      () => (
        <Banner tone="amber" icon={GLYPHS.info}>
          {LONG_LINE}
        </Banner>
      ),
    ],
  ]),
  ...shown(
    "Outcome",
    [
      ["State: done", () => <Outcome state="done" title={SAID.moved.now} line={SAID.booked} children={ways.main} />],
      ["State: closed", () => <Outcome state="closed" title={SAID.cancelled} line={SAID.moved.now} />],
      [
        "On ink",
        () => (
          <Outcome ground="ink" state="done" title={SAID.moved.now} line={SAID.booked}>
            <Button variant="gold" size="small">
              {ACTS.book}
            </Button>
          </Outcome>
        ),
      ],
    ],
    CARD,
  ),
  ...stillToFill,
  ...shown("PanelMissing", [[STATES.empty, () => <PanelMissing line={SAID.missing} />]], CARD),
  ...shown("PanelFailed", [[STATES.wrong, () => <PanelFailed requestId={SAID.reference} onRetry={nothing} />]], CARD),
  ...shown("UpdateReady", [["None waiting", () => <UpdateReady resting={false} copy={SAID.update} />]]),
  ...shown("MessagePreview", [[STATES.rest, () => <MessagePreview>{SAID.preview}</MessagePreview>]]),
  ...shown("VisuallyHidden", [["Heard, not seen", () => <VisuallyHidden>{SAID.saved}</VisuallyHidden>]]),
]);
