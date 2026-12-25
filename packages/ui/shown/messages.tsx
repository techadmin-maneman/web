// The library page's messages and questions (./LibraryPage.tsx).

import { ACTION_ICONS, VERBS } from "@maneman/brand/action-icons";
import { useEffect } from "react";
import { Button } from "../Button.tsx";
import { CheckLine, CheckPanel, CheckWarning } from "../CheckPanel.tsx";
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
import { Notice } from "../Notice.tsx";
import { NoticeLine } from "../NoticeLine.tsx";
import { ProblemCard } from "../ProblemCard.tsx";
import { FormRefusal, Refusal, Refused } from "../Refusal.tsx";
import { Failed, Loading, PanelFailed, PanelLoading, PanelMissing } from "../States.tsx";
import { IconActions } from "../icon-actions.ts";
import { say, type Saying } from "../say.ts";
import { Toast } from "../Toast.tsx";
import { typeLook } from "../type.ts";
import { UpdateReady } from "../UpdateReady.tsx";
import { VisuallyHidden } from "../VisuallyHidden.tsx";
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

const failed = (ground: Ground) => (
  <Failed
    message={SAID.failed}
    retry={ACTS.retry}
    onRetry={nothing}
    button={ground === "ink" ? "onNavy" : "secondary"}
  />
);

/** An Undo whose answer never comes, so the message that has one stays as it is pressed. */
const never = () => new Promise<null>(nothing);

/** Says a message as a screen does, and presses its button where the sample is of the button at work. */
function Says({ press = false, ...saying }: Saying & { readonly press?: boolean }) {
  useEffect(() => {
    say(saying);
    if (!press) return undefined;
    const drawn = setTimeout(() => document.querySelector<HTMLElement>("[data-messages] button")?.click());
    return () => {
      clearTimeout(drawn);
    };
    // Said once, as the sample is drawn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Messages />;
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
  ...shown("NoticeLine", [
    [
      STATES.rest,
      () => (
        <p className={typeLook("caption")}>
          <NoticeLine line={SAID.linkLine} href="#library" more={SAID.more} />
        </p>
      ),
    ],
    [
      "No words to link",
      () => (
        <p className={typeLook("caption")}>
          <NoticeLine line={{ ...SAID.linkLine, link: null }} href="#library" more={SAID.more} />
        </p>
      ),
    ],
  ]),
  ...shown("Refusal", [
    [STATES.wrong, () => <Refusal said={SAID.wrong} />],
    ["In a line", () => <Refusal inline said={SAID.wrong} />],
    [STATES.lines, () => <Refusal said={LONG_LINE} />],
  ]),
  ...shown("FormRefusal", [[STATES.wrong, () => <FormRefusal errors={REFUSALS} failure={REFUSED} boxes={[]} />]]),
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
        <ErrorBoundary fallback={<Notice tone="bad">{SAID.stopped}</Notice>}>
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
  ...shown("CheckPanel", [
    [
      STATES.rest,
      () => (
        <CheckPanel
          question={SAID.refund}
          lines={SAID.refundLines}
          warnings={[SAID.refundWarning]}
          busy={false}
          onSend={nothing}
          onBack={nothing}
        />
      ),
    ],
    [
      STATES.busy,
      () => <CheckPanel busy question={SAID.refund} lines={SAID.refundLines} onSend={nothing} onBack={nothing} />,
    ],
    [
      STATES.off,
      () => (
        <CheckPanel
          busy={false}
          ready={false}
          question={SAID.refund}
          lines={[SAID.noneToRefund]}
          onSend={nothing}
          onBack={nothing}
        />
      ),
    ],
  ]),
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
      ["In a panel", () => <EmptyState look="panel" line={SAID.answered} />],
      ["What to do next", () => <EmptyState look="next" line={SAID.none} detail={SAID.noneDetail} action={book} />],
      ["One line", () => <EmptyState look="line" line={SAID.none} />],
    ],
    CARD,
  ),
  ...shown(
    "Loading",
    [[STATES.busy, (ground) => <Loading label={SAID.loading} ground={ground === "ink" ? "ink" : "paper"} />]],
    CARD_AND_INK,
  ),
  ...shown("Failed", [[STATES.wrong, failed]], CARD_AND_INK),
  ...shown("PanelLoading", [[STATES.busy, () => <PanelLoading />]], CARD),
  ...shown("PanelMissing", [[STATES.empty, () => <PanelMissing line={SAID.missing} />]], CARD),
  ...shown("PanelFailed", [[STATES.wrong, () => <PanelFailed requestId={SAID.reference} onRetry={nothing} />]], CARD),
  ...shown("UpdateReady", [["None waiting", () => <UpdateReady resting={false} copy={SAID.update} />]]),
  ...shown("MessagePreview", [[STATES.rest, () => <MessagePreview>{SAID.preview}</MessagePreview>]]),
  ...shown("VisuallyHidden", [["Heard, not seen", () => <VisuallyHidden>{SAID.saved}</VisuallyHidden>]]),
]);
