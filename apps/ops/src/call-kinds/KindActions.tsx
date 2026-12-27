// What may be done with a whole kind of call, at the right of its page's head, and at the foot of a phone's: its draft
// approved or discarded, a version before brought back as a draft, and the kind retired or brought back.

import { VERBS } from "@maneman/brand/action-icons";
import { ActionBar } from "@maneman/ui/ActionBar";
import { Button } from "@maneman/ui/Button";
import { ConfirmSheet } from "@maneman/ui/ConfirmSheet";
import { Notice } from "@maneman/ui/Notice";
import { Popover, PopoverItem } from "@maneman/ui/Popover";
import { Toast } from "@maneman/ui/Toast";
import { useOneAtATime } from "@maneman/ui/useOneAtATime";
import { apiNow } from "@maneman/web-kit/clock";
import { todayInIndia } from "@maneman/web-kit/dates";
import { errorText } from "@maneman/web-kit/refusal";
import { changesBetween } from "@rules/policy/call-kinds.ts";
import { useState, type ReactNode } from "react";
import { callKinds as copy } from "../content/call-kinds.ts";
import { PageActions } from "../frame/PageHead.tsx";
import { focusHead } from "../lib/focus-head.ts";
import { mayBeIn } from "../lib/may-be-in.ts";
import { isOnCalls } from "./agent-state.ts";
import { ApproveKind } from "./ApproveKind.tsx";
import { APPROVE_LOOK } from "./approve-look.ts";
import { newestShape } from "./came-first.ts";
import { FlowLinks } from "./FlowLinks.tsx";
import { retiredOf } from "./kind-files.ts";
import { FileLinks } from "./KindFiles.tsx";
import { useInSight } from "../lib/in-sight.ts";
import { kindsApi, type Kind, type Tries } from "./kinds-api.ts";
import { TestKind } from "./TestKind.tsx";
import { saysFirstOverPage, sendOver, wasMine } from "./sending.ts";
import styles from "./kind-screen.module.css";

/**
 * What is asked before it is done: `back` with the version it goes back to. Either that takes a draft away keeps the kind
 * it was asked over, so one somebody changed while it was open is refused, though the page has theirs by then.
 */
type Asked =
  | { readonly what: "approve" }
  /** A test call, with the caller to play where one was pressed. */
  | { readonly what: "test"; readonly caller?: string }
  | { readonly what: "retire" }
  | { readonly what: "discard"; readonly over: Kind }
  | { readonly what: "back"; readonly over: Kind; readonly version: number };

interface Came {
  readonly tone: "bad" | "warning";
  readonly words: ReactNode;
}

interface Write {
  /** The kind it is made over. */
  readonly over: Kind;
  readonly write: () => ReturnType<typeof kindsApi.kind>;
  readonly isIn: (now: Kind, code: string) => boolean | Promise<boolean>;
  readonly done: string | null;
}

/** Whether what was refused is on its way by now, or refused once more. */
const wasSentAgain =
  (was: Kind) =>
  ({ agent }: Kind) =>
    agent !== null && (agent.state !== "not_updated" || agent.fault?.since !== was.agent?.fault?.since);

const discarding = (over: Kind): Write => ({
  over,
  write: () => kindsApi.discard(over.id, over.revision),
  isIn: (now) => now.draft === null && now.live?.version === over.live?.version,
  done: copy.discard.done,
});
const goingBack = (over: Kind, version: number): Write => ({
  over,
  write: () => kindsApi.goBack(over.id, over.revision, version),
  isIn: (now, code) => mayBeIn(code) && now.revision !== over.revision && wasMine(now.draft?.set),
  done: null,
});

export function useKindActs(kind: Kind, onKind: (kind: Kind) => void) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [came, setCame] = useState<Came | null>(null);
  const [toast, setToast] = useState({ times: 0, words: "" });
  const [busy, once] = useOneAtATime();
  /** Whether what is being sent is the refused one again, which alone turns Try again's busy mark. */
  const [trying, setTrying] = useState(false);
  const ask = (next: Asked | null) => {
    setCame(null);
    setAsked(next);
    if (next === null) focusHead();
  };
  const say = (words: string) => {
    setToast(({ times }) => ({ times: times + 1, words }));
  };
  const send = ({ over, write, isIn, done }: Write) =>
    once(async () => {
      ask(null);
      const sent = await sendOver(over, { write, isIn, onKind });
      if (sent.ok) {
        if (done !== null) say(done);
        return;
      }
      const { first, now, failure } = sent;
      if (failure.code === "in_use" && now !== null && now.used_by.length > 0) {
        const words = (
          <>
            <FlowLinks flows={now.used_by} />
            {copy.retire.used(now.used_by.length)}
          </>
        );
        setCame({ tone: "bad", words });
        return;
      }
      const retired = failure.fields?.[0] === "library" && now !== null ? retiredOf(now.live?.shape, now.files) : [];
      if (retired.length > 0) {
        const words = (
          <>
            <FileLinks files={retired} />
            {copy.restore.files(retired.length)}
          </>
        );
        setCame({ tone: "bad", words });
        return;
      }
      if (first === null) {
        setCame({ tone: "bad", words: errorText(copy.changeErrors, failure) });
        return;
      }
      setCame({ tone: "warning", words: saysFirstOverPage(first, todayInIndia(apiNow())) });
    });
  return {
    ...{ asked, ask, came, setCame, toast, say, busy, trying },
    discard: (over: Kind) => send(discarding(over)),
    goBack: (over: Kind, version: number) => send(goingBack(over, version)),
    retire: () =>
      send({
        over: kind,
        write: () => kindsApi.retire(kind.id),
        isIn: (now) => now.retired !== null,
        done: copy.retire.done,
      }),
    restore: () =>
      send({
        over: kind,
        write: () => kindsApi.restore(kind.id),
        isIn: (now) => now.retired === null,
        done: copy.restore.done,
      }),
    tryAgain: async () => {
      setTrying(true);
      await send({
        over: kind,
        write: () => kindsApi.tryAgain(kind.id),
        isIn: wasSentAgain(kind),
        done: null,
      });
      setTrying(false);
    },
  };
}
export type KindActs = ReturnType<typeof useKindActs>;

function More({ kind, acts: { ask, setCame, busy }, phone }: { kind: Kind; acts: KindActs; phone: boolean }) {
  return (
    <Popover
      look="box"
      label={copy.more}
      button={copy.more}
      settling={busy}
      align={phone ? "start" : "end"}
      side={phone ? "above" : "below"}
      className={phone ? styles.more : undefined}
    >
      {(close) => (
        <>
          {kind.draft !== null && kind.live !== null && (
            <PopoverItem
              settling={busy}
              onClick={() => {
                close();
                ask({ what: "discard", over: kind });
              }}
            >
              {copy.discard.button}
            </PopoverItem>
          )}
          <PopoverItem
            settling={busy}
            onClick={() => {
              close();
              if (kind.keeps) setCame({ tone: "bad", words: copy.retire.keeps(kind.name) });
              else ask({ what: "retire" });
            }}
          >
            {copy.retire.button}
          </PopoverItem>
        </>
      )}
    </Popover>
  );
}

/** The kind's buttons, for whoever may change it: in the page's head, or at the foot of a phone's. */
export function KindButtons(props: {
  readonly kind: Kind;
  readonly acts: KindActs;
  readonly phone: boolean;
  /** How the draft stands by its tries; null until that is read. */
  readonly stands: Tries["stands"] | null;
}) {
  const { kind, acts, phone, stands } = props;
  if (!kind.mine) return null;
  if (kind.retired !== null) {
    return (
      <PageActions>
        <Button icon={VERBS.restore} variant="secondary" busy={acts.busy} onClick={() => void acts.restore()}>
          {copy.restore.button}
        </Button>
      </PageActions>
    );
  }
  // A draft nobody tried, or one its tries hold up, is rung before it is approved.
  const isTestFirst = kind.draft !== null && (stands === "not_tested" || stands === "worse");
  const buttons = (
    <>
      <More kind={kind} acts={acts} phone={phone} />
      <Button
        words
        variant={isTestFirst ? "primary" : "secondary"}
        disabled={acts.busy}
        onClick={() => {
          acts.ask({ what: "test" });
        }}
      >
        {copy.test.button}
      </Button>
      {kind.draft !== null && (
        <Button
          words
          variant={stands === null || isTestFirst ? "secondary" : APPROVE_LOOK}
          disabled={acts.busy}
          onClick={() => {
            acts.ask({ what: "approve" });
          }}
        >
          {copy.approve.button}
        </Button>
      )}
    </>
  );
  return phone ? <ActionBar className={styles.foot}>{buttons}</ActionBar> : <PageActions>{buttons}</PageActions>;
}

/** What came of the last press, over the page's words. */
export function KindCame({ came, toast }: KindActs) {
  const line = useInSight(came);
  return (
    <>
      {came !== null && (
        <Notice tone={came.tone}>
          <span ref={line} role="alert">
            {came.words}
          </span>
        </Notice>
      )}
      {toast.times > 0 && <Toast key={toast.times}>{toast.words}</Toast>}
    </>
  );
}

interface AskedProps {
  readonly kind: Kind;
  readonly acts: KindActs;
  readonly onKind: (kind: Kind) => void;
  readonly onScored: () => void;
  /** Closed with nothing sent: its drawer read the test calls anew, so the page behind it is read again, the kind too. */
  readonly onClosed: () => void;
}

/** What is asked in a drawer of its own: a test call, and the approval. */
function AskedDrawer({
  kind,
  acts: { ask, say, setCame },
  onKind,
  onScored,
  onClosed,
  asked,
  no,
}: AskedProps & { readonly asked: Extract<Asked, { what: "approve" | "test" }>; readonly no: () => void }) {
  const gone = (words: string) => {
    no();
    setCame({ tone: "warning", words });
  };
  const closed = () => {
    no();
    onClosed();
  };
  if (asked.what === "test") {
    return (
      <TestKind kind={kind} caller={asked.caller} onKind={onKind} onScored={onScored} onGone={gone} onClose={closed} />
    );
  }
  return (
    <ApproveKind
      kind={kind}
      onKind={onKind}
      onClose={closed}
      onApproved={() => {
        no();
        say(kind.agent?.fault?.why === "unreachable" ? copy.approve.doneAlone : copy.approve.done);
      }}
      onTest={() => {
        ask({ what: "test" });
      }}
      onGone={gone}
    />
  );
}

/** What is asked before it is done, in a sheet, and the approval in its drawer. */
export function KindAsked(props: AskedProps) {
  const { kind, acts } = props;
  const { asked, ask, discard, goBack, retire } = acts;
  const no = () => {
    ask(null);
  };
  if (asked === null) return null;
  switch (asked.what) {
    case "test":
    case "approve":
      return <AskedDrawer {...props} asked={asked} no={no} />;
    case "discard": {
      const { over } = asked;
      const many = over.live === null ? 0 : changesBetween(over.live.shape, newestShape(over)).length;
      const { asks, body, stays, button, no: keep } = copy.discard;
      return (
        <ConfirmSheet
          title={asks(many)}
          body={isOnCalls(over) ? body : stays}
          yes={button}
          no={keep(many)}
          tone="danger"
          onYes={() => void discard(over)}
          onNo={no}
        />
      );
    }
    case "retire": {
      const { asks, body, button, no: keep } = copy.retire;
      return (
        <ConfirmSheet
          title={asks(kind.name)}
          body={body}
          yes={button}
          no={keep}
          onYes={() => void retire()}
          onNo={no}
        />
      );
    }
    case "back": {
      const { asks, body, yes, no: notNow } = copy.history;
      const { over, version } = asked;
      return (
        <ConfirmSheet
          title={asks}
          body={body(over.draft !== null)}
          yes={yes}
          no={notNow}
          onYes={() => void goBack(over, version)}
          onNo={no}
        />
      );
    }
  }
}
